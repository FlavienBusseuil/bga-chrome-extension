import ConfigurationWithGames from './js/config/configurationWithGames';
import { isNumber } from './js/utils/misc/isNumber';
import { waitForObj } from './js/utils/misc/wait';
import { locationChangeManager } from './js/utils/misc/locationChangeManager';
import { getUrl, isMobile, isFirefox } from "./js/utils/browser";
import { bgaUrl } from "./js/utils/constants";
import {
	buildMainCss,
	initGamesObserver,
	initChatObserver,
	initTitleObserver,
	stopTitleObserver,
	initLeftMenu,
	setFloatingRightMenu,
	initBugMessage,
	buildOptions,
	initGameListObserver,
	initGamePanelObserver,
	initChatIcon,
	setChatStyle,
	setEloStyle,
	setBeginnerStatusStyle,
	initDarkMode,
	refreshMutedPlayers,
	displayInformationPopup
} from './js/ui/content/functions';
import { getGameConfig as getGameFileConfig, loadGameConfig as loadGameFileConfig } from "./js/config/games";

// The script is injected in every frame: in an iframe, only a game (like the game frame of the table view)
// or a replay (/archive/archive/frame.html in the replay page) needs it
const isTopFrame = window.self === window.top;
const isGameFrame = !isTopFrame && /^\/(\d+\/[^/]+|archive\/)/.test(window.location.pathname);

// The buttons replaced in the game frame (sandboxed by BGA, it can't navigate the top window) ask the top frame to navigate
if (isTopFrame) {
	window.addEventListener('message', (event) => {
		const url = event.data?.bgaextNavigate;

		if (event.origin === window.location.origin && typeof url === 'string' && url.startsWith(`${bgaUrl}/`)) {
			window.location.href = url;
		}
	});
}

const config = new ConfigurationWithGames();
let currentObserver: MutationObserver | null = null;
let pageType: string;
let prevPageType = '';
let chatbardock: Element | null = null;
let gameName = '';

// The chat bar position is read at most once per displayed frame (requestAnimationFrame), with the last mouse position:
// whatever the browser and the mouse, and right before the rendering, when reading the layout costs the least
let lastMouseEvent: MouseEvent | null = null;
let autoHideFrame = 0;

const checkChatVisibility = () => {
	autoHideFrame = 0;

	if (!chatbardock?.isConnected) {
		chatbardock = document.querySelector('#chatbardock');
	}

	if (chatbardock && lastMouseEvent) {
		const clientRect = chatbardock.getBoundingClientRect();
		const minX = clientRect.x - 100;
		const maxX = clientRect.x + clientRect.width + 100;
		const minY = clientRect.y - 50;
		const visible = lastMouseEvent.clientX > minX && lastMouseEvent.clientX < maxX && lastMouseEvent.clientY > minY;

		chatbardock.classList.toggle('bgaext_hidden', !visible);
	}
};

const autoHideChat = (e: MouseEvent) => {
	lastMouseEvent = e;

	if (!autoHideFrame) {
		autoHideFrame = requestAnimationFrame(checkChatVisibility);
	}
};

// Incremented on each navigation: pending retries of the previous page are dropped
let locationVersion = 0;

const initObserver = (page: string, version = locationVersion, tries = 60) => {
	if (version !== locationVersion) {
		return;
	}

	console.debug(`[bga extension] init observer for page ${page}`);

	if (page === 'game') {
		currentObserver = initGamesObserver(config, gameName);
	} else if (page === 'gamepanel') {
		currentObserver = initGamePanelObserver(config);
	} else {
		currentObserver = initGameListObserver(config, page);
	}

	if (!currentObserver) {
		if (tries > 0) {
			setTimeout(() => initObserver(page, version, tries - 1), 500);
		}
	} else {
		initChatObserver(config);

		if (!config.isAnimatedTitle()) {
			initTitleObserver();
		}

		if (page === 'game' && config.isChatBarAutoHide()) {
			document.querySelector('body')?.addEventListener('mousemove', autoHideChat);
		}
	}
};

const initGame = (gameName: string, mode: 'game' | 'archive') => {
	if (!isMobile && mode === 'game' && (config.isGlobalFloatingMenu() || config.isGameFloatingMenu(gameName))) {
		setFloatingRightMenu(config, true);
	}

	// the side menu is configured in the configuration file of the game
	loadGameFileConfig(gameName).then(() => {
		const gameConfig = config.getGameConfig(gameName);

		buildOptions(config, gameName, gameConfig, mode === 'game');

		if (gameConfig) {
			initLeftMenu(config, gameConfig, config.isLeftMenuEnabled(gameName), getGameFileConfig(gameName)?.twoTeams || false);
		} else {
			console.debug(`[bga extension] no configuration found for game ${gameName}`);
		}
	});

	if (!isMobile && mode === 'archive') {
		// in the replay page (/tablereplay), the controls are created after the initialization of the frame
		waitForObj('#archivecontrol_editmode').then((elt) => {
			const el = elt as HTMLElement;

			// the page can be initialized several times: create the button and its listeners once
			if (!el.querySelector(':scope > .fa-window-restore')) {
				const fa = document.createElement('i');
				fa.className = 'fa fa-window-restore';
				fa.onclick = () => document.documentElement.classList.add('bgaext_archive_floating_menu');

				let isDragging = false;
				let startX: number, startY: number, initialLeft: number, initialTop: number;

				el.addEventListener('mousedown', (e: any) => {
					// the menu can only be moved once it is floating
					if (e.target.tagName === 'A' || !document.documentElement.classList.contains('bgaext_archive_floating_menu')) {
						return;
					}

					e.preventDefault();

					isDragging = true;

					startX = e.clientX;
					startY = e.clientY;

					const rect = el.getBoundingClientRect();
					initialLeft = rect.left;
					initialTop = rect.top;

					el.style.cursor = 'grabbing';
				});

				document.addEventListener('mousemove', (e) => {
					if (!isDragging) return;

					const deltaX = e.clientX - startX;
					const deltaY = e.clientY - startY;
					const left = Math.max(initialLeft + deltaX, 0);
					const top = Math.max(initialTop + deltaY, 0);

					el.style.left = `${left}px`;
					el.style.top = `${top}px`;
					el.style.bottom = 'auto';
					el.style.right = 'auto';
				});

				document.addEventListener('mouseup', () => {
					if (isDragging) {
						isDragging = false;
						el.style.cursor = 'grab';
					}
				});
				el.prepend(fa);
			}
		});
	}

	initDarkMode(config, gameName);
	setHtmlGameClass();
};

const manageLocationChange = (pathname: string) => {
	console.log('[bga extension] load path', pathname);
	locationVersion++;

	const pageInfo = pathname.substring(1).split('.')[0]?.split('/');
	const gamePage = pageInfo && pageInfo.length >= 2 && isNumber(pageInfo[0] as string);

	if (window.location.hostname === 'studio.boardgamearena.com' && !gamePage) {
		const pageName = pageInfo && pageInfo[0] || 'welcomestudio';
		setHtmlClass(pageName);
		initChatIcon(config);

		if (pageInfo && pageInfo.length >= 2 && isNumber(pageInfo[0] as string)) {
			gameName = pageInfo[1] as string;
		} else {
			gameName = 'studio';
		}

		initDarkMode(config, gameName);

		return 'studio';
	}

	if (pathname === '/gamepanel' && config.isLobbyRedirectionEnable()) {
		const params = window.location.search.substring(1).split('&');
		const gameParam = params.find(p => p.startsWith('game'));
		const tableParam = params.find(p => p.startsWith('table'));

		if (gameParam && tableParam) {
			const redirectUrl = `https://boardgamearena.com/table?${tableParam}&nr=true`;
			window.location.replace(redirectUrl);
			return 'general';
		}
	}

	if (currentObserver) {
		currentObserver.disconnect();
		currentObserver = null;
	}

	if (gamePage) {
		gameName = pageInfo[1] as string;

		initObserver('game');
		initGame(gameName, 'game');

		return 'game';
	}

	// This is not a game page : load the home page management script
	if (!document.getElementById('ext_homepage')) {
		waitForObj('head').then(() => {
			console.debug("[bga extension] load home page management script");
			const script = document.createElement('script');
			script.id = 'ext_homepage';
			script.src = `${getUrl('/js/homepage.js')}?&time=${new Date().getTime()}`;
			document.head.appendChild(script);
		});
	}

	const pageName = pageInfo && pageInfo[0] || 'welcome';

	if (pageName === 'blank') {
		return 'blank';
	}

	if (pageName === 'welcome') {
		// send home display configuration to the home page management script
		waitForObj('body').then(sendHomeConfiguration);
	}

	if (pageName === 'tutorial') {
		gameName = window.location.search.substring(1).split('&').find(p => p.startsWith('game'))?.split('=')[1] || 'general';
		initDarkMode(config, gameName);
		setHtmlGameClass();
		return 'general';
	}

	if (pageName === 'archive') {
		initObserver('game');

		waitForObj('[href*="table="]').then((elt) => {
			const aelt = elt as HTMLAnchorElement;
			gameName = aelt.href.substring(aelt.href.lastIndexOf('/') + 1).split('?')[0] as string;
			initGame(gameName, 'archive');
		});
		return 'general';
	}

	if (pageName === 'tableview') {
		setHtmlClass(pageName);
		return 'general';
	}

	initChatIcon(config);
	initDarkMode(config, 'general');

	setHtmlClass(pageName);

	if (pageName === 'forum') {
		return 'forum';
	}

	if (pageName.startsWith('gamepanel')) {
		initObserver('gamepanel');
	} else if (pageName.startsWith('gamelist')) {
		initObserver('gamelist');
	} else if (pageName.startsWith('lobby')) {
		initObserver('lobby');
	} else if (pageName.startsWith('bugcreate')) {
		initObserver('other');
		initBugMessage(config);
	} else {
		initObserver('other');
	}
	return 'general';
};

const setHtmlClass = (page: string) => {
	const oldClasses = Array.from(document.documentElement.classList).filter(c => c.startsWith('bgaext') && c !== 'bgaext_bright');

	oldClasses.forEach(oldClass => {
		document.documentElement.classList.remove(oldClass);
	})

	document.documentElement.classList.add(`bgaext_${page}`);

	if (config.isSolidBackground()) {
		document.documentElement.classList.add('bgaext_solid_back');
	}
	if (config.chatDarkIcons()) {
		document.documentElement.classList.add('bgaext_chat_dark_icons');
	}
	if (config.isGeneralChatHidden()) {
		document.documentElement.classList.add('bgaext_general_chat_hidden');
	}
};

const setHtmlGameClass = () => {
	document.documentElement.classList.add('bgaext_game');

	if (config.isSolidBackground()) {
		document.documentElement.classList.add('bgaext_solid_back');
	}

	if (config.chatDarkIcons()) {
		document.documentElement.classList.add('bgaext_chat_dark_icons');
	}
};

const sendHomeConfiguration = () => {
	const homeConfig = { ...config.getHomeConfig(), ...config.getAdvancedHomeConfig() };
	if (!homeConfig.advanced) {
		homeConfig.html = "";
	}
	const detail = JSON.stringify(homeConfig);
	console.debug('[bga extension] send home configuration', detail);
	document.body.dispatchEvent(new CustomEvent('bga_ext_send_homepage_config', { detail }));
};

type TableId = string;
const setTableAccessMaxLevel = (tableId: TableId, maxLevel: number) => {
	console.debug(`[bga extension] Search my level for table ${tableId}. Is it ${maxLevel}?`);
	const key = new Date().getTime();
	const levels = [0, 1, 2, 3, 4, 5, 6].map(l => `level${l}=${maxLevel > l}`).join('&');
	const endPoint = `/table/table/changeTableAccessLevel.html?table=${tableId}&${levels}&dojo.preventCache=${key}`;
	const detail = JSON.stringify({ method: 'GET', endPoint, key, type: 'changeTableAccessLevel', data: { tableId, level: maxLevel }, errorResult: { data: 'ko' } });
	document.body.dispatchEvent(new CustomEvent('bga_ext_api_call', { detail }));
};

const setTableAccessLevels = (tableId: TableId, minLevel: number, maxLevel: number) => {
	const key = new Date().getTime();
	const levels = [0, 1, 2, 3, 4, 5, 6].map(l => `level${l}=${l >= minLevel && l <= maxLevel}`).join('&');
	const endPoint = `/table/table/changeTableAccessLevel.html?table=${tableId}&${levels}&dojo.preventCache=${key}`;
	const detail = JSON.stringify({ method: 'GET', endPoint, key, type: 'changeTableAccessLevel', data: { tableId, level: -1 }, errorResult: { data: 'ko' } });
	document.body.dispatchEvent(new CustomEvent('bga_ext_api_call', { detail }));
};

const setTableAccessReputation = (tableId: TableId, karma: number) => {
	console.debug(`[bga extension] Set karma restriction value to ${karma} for table ${tableId}`);
	const key = new Date().getTime();
	const endPoint = `/table/table/changeTableAccessReputation.html?table=${tableId}&karma=${karma}&dojo.preventCache=${key}`;
	const detail = JSON.stringify({ method: 'GET', endPoint, key, type: 'changeTableAccessReputation', data: { tableId } });
	document.body.dispatchEvent(new CustomEvent('bga_ext_api_call', { detail }));
};

const setTableOpened = (tableId: TableId) => {
	console.debug(`[bga extension] Open table ${tableId}`);
	const key = new Date().getTime();
	const endPoint = `/table/table/openTableNow.html?table=${tableId}&dojo.preventCache=${key}`;
	const detail = JSON.stringify({ method: 'GET', endPoint, key, type: 'openTableNow' });
	document.body.dispatchEvent(new CustomEvent('bga_ext_api_call', { detail }));
};

const changeCss = (pageType: string) => {
	if (pageType !== prevPageType) {
		prevPageType = pageType;

		console.debug(`[bga extension] Load css for page type ${pageType}`);

		switch (pageType) {
			case 'game':
				buildMainCss(config.getGameCss());
				break;
			case 'studio':
				buildMainCss(config.getStudioCss());
				break;
			case 'forum':
				buildMainCss(config.getForumCss());
				break;
			default:
				buildMainCss(config.getAllCss());
				break;
		}
	}
};

const changeLocation = (loc: string) => {
	pageType = manageLocationChange(loc);
	changeCss(pageType);
};

const initSidePanel = () => {
	if (!isMobile && !isFirefox && !document.getElementById("bgaext-side-panel")) {
		const extIcon = document.createElement('span');
		extIcon.id = "bgaext-side-panel";
		// A window with a column on the right, like the side panel icon of Chrome
		extIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">'
			+ '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M14.5 4v16"/>'
			+ '<path d="M17 8.5h1.5M17 11.5h1.5M17 14.5h1.5" stroke-linecap="round"/></svg>';
		extIcon.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'openSidePanel' }));
		document.body.appendChild(extIcon);
		chrome.runtime.sendMessage({ type: 'checkSidePanel' });
	}
};

const initPage = () => {
	config.isEmpty() && document.dispatchEvent(new CustomEvent('bga_ext_get_config', {}));

	locationChangeManager.onLocationChange(changeLocation);

	waitForObj('head').then(() => {
		console.debug('[bga extension] bga api script loading...');
		const script = document.createElement('script');
		script.id = 'ext_bga_api';
		script.src = `${getUrl('/js/bgaApi.js')}?&time=${new Date().getTime()}`;
		document.head.appendChild(script);

		setEloStyle(config);
		setBeginnerStatusStyle(config);
	});

	waitForObj('body').then(() => {
		if (pageType === 'general' && isTopFrame) {
			setTimeout(() => displayInformationPopup(config), 2000);
		}

		if (isTopFrame && config.isSidePanelIconVisible()) {
			initSidePanel();
		}

		document.body.addEventListener('bga_ext_api_result', (data) => {
			const evtDetail = JSON.parse((data as CustomEvent).detail);

			console.debug(`[bga extension] Event ${evtDetail.type} received`, evtDetail);

			if (evtDetail.type === 'createnew') {
				const tableId = evtDetail.response.data.table;
				const karmaRestriction = config.getKarmaRestriction();

				if (karmaRestriction > 0) {
					setTableAccessReputation(tableId, 3);
				} else if (config.isBetterPlayerRestriction() || config.getLevelPlayerRestriction()) {
					setTableAccessMaxLevel(tableId, 6);
				} else if (config.isAutoOpenEnable()) {
					setTableOpened(tableId);
				}
			} else if (evtDetail.type === 'changeTableAccessReputation') {
				if (config.isBetterPlayerRestriction() || config.getLevelPlayerRestriction()) {
					setTableAccessMaxLevel(evtDetail.data.tableId, 6);
				} else if (config.isAutoOpenEnable()) {
					setTableOpened(evtDetail.data.tableId);
				}
			} else if (evtDetail.type === 'changeTableAccessLevel') {
				if (evtDetail.response.data === 'ok') {
					if (evtDetail.data.level > 0) {
						setTableAccessMaxLevel(evtDetail.data.tableId, evtDetail.data.level - 1);
					} else if (config.isAutoOpenEnable()) {
						setTableOpened(evtDetail.data.tableId);
					}
				} else {
					const levelPlayerRestriction = config.getLevelPlayerRestriction();
					const myLevel = evtDetail.data.level;

					if (levelPlayerRestriction) {
						const minLevel = Math.max(myLevel - levelPlayerRestriction, 0);
						const maxLevel = Math.min(myLevel + levelPlayerRestriction, 6);

						console.debug(`[bga extension] My level is ${myLevel}. Set authorized levels between ${minLevel} and ${maxLevel}`);
						setTableAccessLevels(evtDetail.data.tableId, minLevel, maxLevel);
					} else if (config.isAutoOpenEnable()) {
						console.debug(`[bga extension] My level is ${myLevel}. Players with higher level are not allowed`);
						setTableOpened(evtDetail.data.tableId);
					}
				}
			}
		});

		document.body.addEventListener('bga_ext_get_homepage_config', () => {
			// the home page script is loaded on every page, the configuration is only useful on the home page
			if (document.documentElement.classList.contains("bgaext_welcome")) {
				sendHomeConfiguration();
			}
		});
	});
};

if (isTopFrame || isGameFrame) {
	config.init().then(initPage);
}

document.addEventListener('bga_ext_update_config', (data) => {
	const key = (data as CustomEvent).detail.key as string;

	console.debug('[bga extension] configuration updated', key);
	if (key === 'hideGeneralChat') {
		setChatStyle(config);
	} else if (key === 'hideElo' || key === 'hideArenaElo') {
		setEloStyle(config);
	} else if (key === 'hideBeginnerStatus') {
		setBeginnerStatusStyle(config);
	} else if (key === 'muted') {
		refreshMutedPlayers(config);
	} else if (key === 'solidBack') {
		location.reload();
	} else if (key === 'inProgress' || key === 'hideChatUserNames' || key === 'hideDisabledArenaGames' || key === 'hideFullscreenLoadingLogo') {
		if (pageType === 'general') {
			buildMainCss(config.getAllCss());
		}
	} else if (key === 'home') {
		localStorage.removeItem('bga-homepage-newsfeed-slots');
		localStorage.removeItem('bga-homepageNewsSeen');

		if (pageType === 'general') {
			buildMainCss(config.getAllCss());
		}
		if (document.documentElement.classList.contains("bgaext_welcome")) {
			sendHomeConfiguration();
		}
	} else if (key === 'hideSocialMessages') {
		if (document.documentElement.classList.contains("bgaext_welcome") || document.documentElement.classList.contains("bgaext_player")) {
			location.reload();
		}
	} else if (key === 'animatedTitle') {
		if (config.isAnimatedTitle()) {
			stopTitleObserver();
		} else {
			initTitleObserver();
		}
	} else if (['hideLogTimestamp', 'chatBarAutoHide'].includes(key)) {
		if (pageType === 'game') {
			buildMainCss(config.getGameCss());

			if (config.isChatBarAutoHide()) {
				document.querySelector('body')?.addEventListener('mousemove', autoHideChat);
			} else {
				document.querySelector('body')?.removeEventListener('mousemove', autoHideChat);
			}
		}
	} else if (key === 'chatLightIcons') {
		if (config.chatDarkIcons()) {
			document.documentElement.classList.add('bgaext_chat_dark_icons');
		} else {
			document.documentElement.classList.remove('bgaext_chat_dark_icons');
		}
	}
});

const displayForum = () => {
	if (!document.documentElement.classList.contains('bgaext_forum_visible')) {
		console.debug('[bga extension] forum iframe displayed');
		document.documentElement.classList.add('bgaext_forum_visible');
	}
};

const displayMelodice = () => {
	if (!document.documentElement.classList.contains('bgaext_melodice_visible')) {
		console.debug('[bga extension] melodice iframe displayed');
		document.documentElement.classList.add('bgaext_melodice_visible');
	}
};

chrome.runtime.onMessage.addListener((message) => {
	if (message.to === "MAIN_PAGE") {
		switch (message.payload.key) {
			case 'bga_ext_forum_visible':
				// hack to avoid default theme flashing for forum
				setTimeout(displayForum, 0);
				break;
			case 'bga_ext_melodice_visible':
				chrome.runtime.sendMessage({ to: 'MELODICE', payload: { key: 'bga_ext_game_name', name: gameName } });
				// hack to avoid light theme flashing for melodice
				setTimeout(displayMelodice, 0);
				break;
			case 'bga_ext_sidepanel_opened':
				document.documentElement.classList.add('bgaext_sidepanel_opened');
				break;
			case 'bga_ext_sidepanel_closed':
				document.documentElement.classList.remove('bgaext_sidepanel_opened');
				break;
		}
	}
});