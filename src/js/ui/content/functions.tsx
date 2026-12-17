import { render } from "preact";

import {
	initLeftMenu,
	buildLeftMenu,
	buildLeftMenuCss,
} from './leftMenu/functions';
import { setFloatingRightMenu } from './rightMenu/functions';
import { initBugMessage } from './studio/functions';
import { initGameListObserver } from './gameList/functions';
import { initDarkMode, removeDarkMode } from './darkMode/functions';
import ConfirmationPopup from './misc/ConfirmationPopup';
import InformationPopup from './misc/InformationPopup';
import { waitForObj } from '../../utils/misc/wait';
import shouldFilter from '../../config/filteredLogs';
import { isMobile } from "../../utils/browser";
import { i18n } from "../../utils/browser/i18n";
import { bgaUrl } from "../../utils/constants";
import type Configuration from "../../config/configuration";
import { COMMON_CSS } from "../../config/configuration.constants";
import type { Game as GameConfig } from "../../config/models";
import { manageStartButton } from "./misc/functions";

const buildMainCss = (code: string) => {
	waitForObj('head').then(() => {
		let style = document.getElementById('cde_bga_ext');

		if (!style) {
			style = document.createElement('style');
			style.id = 'cde_bga_ext';
			document.head.appendChild(style);
		}
		style.textContent = `${COMMON_CSS}${code}`;
	});
};

let mutedPlayers: string[] = [];
interface LastMessage {
	user: string;
	color: string;
	text: string | null;
}

let lastMessage: Record<string, LastMessage> = {};

const mutePlayer = (config: Configuration, evt: MouseEvent) => {
	let elt = evt.target as HTMLElement;
	let playerName: string | undefined, tableId: string | undefined;

	for (let i = 0; i < 10 && !playerName; i++) {
		playerName = elt?.dataset?.player;
		tableId = elt?.dataset?.table;
		elt = elt?.parentNode as HTMLElement;
	}

	const doMute = () => {
		if (!playerName || !tableId) {
			console.error(`[bga extension] trying to mute invalid player ${playerName}`, tableId, elt); // should never happen
			return
		}

		console.info(`[bga extension] Mute player ${playerName}`, mutedPlayers);
		config.mutePlayer(playerName);

		if (config.isMuteWarning()) {
			const msg = `${playerName} has been muted, I will no longer receive their messages. \n[Feature provided by: https://en.doc.boardgamearena.com/ChromeExtension]`;
			const endPoint = `/table/table/say.html`;
			const key = new Date().getTime();
			const body = new URLSearchParams({ table: tableId, msg, noerrortracking: 'true', "dojo.preventCache": key.toString() }).toString();
			const detail = JSON.stringify({ method: 'POST', endPoint, key, body, type: 'say' });
			document.body.dispatchEvent(new CustomEvent('bga_ext_api_call', { detail }));
		}
	};

	const popupConfig = config.getPopupConfiguration();

	if (!popupConfig.muteWarning) {
		doMute();
	} else {
		const container = document.createElement('div');
		container.id = "bgaext_popup_container";
		document.body.appendChild(container);

		const close = () => {
			container.remove();
		}
		const confirm = (stopWarn: boolean) => {
			if (stopWarn) {
				popupConfig.muteWarning = false;
				config.setPopupConfiguration(popupConfig);
			}
			doMute();
			close();
		};

		render(<ConfirmationPopup type='mute_player' confirm={confirm} cancel={close} config={config} />, container);
	}
};

const displayInformationPopup = (config: Configuration) => {
	const popupConfig = config.getPopupConfiguration();

	if (popupConfig?.infosDialog === "off") {
		return;
	}

	const now = new Date().getTime();
	const showDate = parseInt(popupConfig.infosDialog || '0', 10);

	if (showDate > now) {
		console.debug("[bga extension] Information popup not yet ready to be displayed", { showDate });
		return;
	}

	popupConfig.infosDialog = `${now + 8 * 60 * 60 * 1000}`;
	config.setPopupConfiguration(popupConfig);

	const container = document.createElement('div');
	container.id = "bgaext_popup_container";
	document.body.appendChild(container);

	const close = () => {
		popupConfig.infosDialog = "off";
		config.setPopupConfiguration(popupConfig);
		container.remove();
	}
	const later = () => {
		container.remove();
	};

	render(<InformationPopup later={later} close={close} />, container);
};

const refreshMutedPlayers = (config: Configuration) => {
	const chatContainer = document.querySelector('#chatbar');

	mutedPlayers = config.getMutedPlayers();
	if (chatContainer) {
		muteChatAll(config, chatContainer);
	}
};

const hideElement = (elt: Element) => {
	if (!elt.classList.contains('bgaext_chat_hidden')) {
		elt.classList.add('bgaext_chat_hidden');
	}
	if (elt.classList.contains('bgaext_chat_visible')) {
		elt.classList.remove('bgaext_chat_visible');
	}
};

const displayElement = (elt: Element, force?: boolean) => {
	if (elt.classList.contains('bgaext_chat_hidden')) {
		elt.classList.remove('bgaext_chat_hidden');
	}
	if (force && !elt.classList.contains('bgaext_chat_visible')) {
		elt.classList.add('bgaext_chat_visible');
	}
};

// The name must be a whole word: muting "Bob" must not hide "Bobby"
const containsPlayerName = (text: string, name: string) => {
	const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return new RegExp(`(?<![\\p{L}\\p{N}_.-])${escapedName}(?![\\p{L}\\p{N}_.-])`, 'u').test(text);
};

const hideMutedPlayerWriting = (writingSpanId: string, writingAreaId: string, titleAreaId: string) => {
	const writingSpan = document.getElementById(writingSpanId);
	const writingArea = document.getElementById(writingAreaId);
	const titleArea = document.getElementById(titleAreaId);

	if (!writingSpan || !writingArea || !titleArea) {
		console.error('[bga extension] hideMutedPlayerWriting: missing elements', { writingSpan, writingArea, titleArea }); // should not happen
		return;
	}

	if (writingArea.style.display === 'none' || !writingSpan?.innerHTML || mutedPlayers.find(name => containsPlayerName(writingSpan.textContent || '', name))) {
		hideElement(writingArea);
		displayElement(titleArea, true);
	} else {
		displayElement(writingArea, true);
		hideElement(titleArea);
	}
};

const getMessageText = (container: Element, name: string): string | null => {
	if (container.nodeName === "#text") {
		return container.nodeValue !== name ? container.nodeValue : null;
	}
	if (!container.childNodes || !container.childNodes.length) {
		return null;
	}
	return Array.from(container.childNodes).map((node: ChildNode) => getMessageText(node as Element, name)).find(Boolean)?.trim() || null;
};

const muteChatMessage = (config: Configuration, tableId: string, msg: Element) => {
	try {
		const span = getPlayerNameArea(msg) as HTMLElement;
		const name = span.innerHTML.trim();

		if (mutedPlayers.includes(name)) {
			hideElement(msg);
		} else {
			displayElement(msg);

			lastMessage[tableId] = { user: span.innerHTML.trim(), color: span.style.color, text: getMessageText(msg, name) };

			const trIcon = msg.querySelector('.translate_icon');

			if (trIcon) {
				const muteIconId = trIcon.id.replace('logtr_table', 'mute_icon');
				const action = msg.querySelector('.logaction:not(.bgaext_logaction)');

				if (!document.getElementById(muteIconId)) {
					const muteIcon = document.createElement('div');
					muteIcon.dataset.player = name;
					muteIcon.dataset.table = tableId;
					muteIcon.id = muteIconId;
					muteIcon.className = 'bgaext_chat_mute_icon';
					muteIcon.onclick = (evt) => mutePlayer(config, evt);
					trIcon.parentNode?.appendChild(muteIcon);

					const icon = document.createElement('i');
					icon.classList.add('fa', 'fa-microphone-slash');
					muteIcon.replaceChildren(icon);
				}

				if (action) {
					const br = document.createElement('br');
					action.appendChild(br);

					const button = document.createElement('button');
					button.dataset.player = name;
					button.dataset.table = tableId;
					button.className = 'bgabutton bgabutton_red';
					button.style.width = 'fit-content';
					button.onclick = (evt) => mutePlayer(config, evt);
					button.innerHTML = `<i class="fa fa-microphone-slash"></i> ${i18n("mutePlayerTitle")}`;
					action.classList.add('bgaext_logaction');
					action.appendChild(button);
				}
			}
		}
	}
	catch (error) {
		console.warn("[bga extension] Can't process chat message", { message: msg.outerHTML, error });
	}
};

const playPlop = () => {
	const extAudioTag = document.getElementById('ext_audiosrc_o_alt_Plop') as HTMLAudioElement | null;
	const volumeTag = document.getElementById('soundVolumeControl') as HTMLInputElement | null;
	const volumeValue = volumeTag ? parseFloat(volumeTag.value) / 100 : 0.5

	if (extAudioTag) {
		extAudioTag.volume = volumeValue;
		extAudioTag.play();
	}
};

const muteChatTable = (config: Configuration, chatTable: Element) => {
	try {
		const id = chatTable.id.split('_').pop() as string;
		const messages = Array.from(chatTable.querySelectorAll('.chatlog'));

		const prevLastMessage = lastMessage[id] || { user: '', color: '', text: '' };
		messages.forEach(msg => muteChatMessage(config, id, msg));
		const newLastMessage = lastMessage[id] || { user: '', color: '', text: '' };

		hideMutedPlayerWriting(`is_writing_now_expl_title_table_${id}`, `is_writing_now_title_table_${id}`, `chatwindowlogstitle_content_table_${id}`);
		hideMutedPlayerWriting(`is_writing_now_expl_table_${id}`, `is_writing_now_table_${id}`, `chatwindowtitlenolink_table_${id}`);

		const previewArea = document.getElementById(`chatwindowtitlenolink_table_${id}`) as HTMLElement;
		const previewPlayerSpan = getPlayerNameArea(previewArea) as HTMLElement | null;

		if (previewPlayerSpan) {
			if (lastMessage[id]) {
				if (previewPlayerSpan.textContent !== lastMessage[id].user) {
					previewPlayerSpan.textContent = lastMessage[id].user;
					previewPlayerSpan.style.color = lastMessage[id].color;

					if (previewPlayerSpan.nextSibling) {
						previewPlayerSpan.nextSibling.nodeValue = ` ${lastMessage[id].text}`;
					} else {
						previewPlayerSpan.after(` ${lastMessage[id].text}`);
					}
				}
			} else {
				const sourceElement = document.getElementById(`chatwindowlogstitle_content_table_${id}`);

				if (previewArea && sourceElement && previewArea.innerHTML !== sourceElement.innerHTML) {
					previewArea.replaceChildren();

					Array.from(sourceElement.childNodes).forEach(node => {
						previewArea.appendChild(node.cloneNode(true));
					});
				}
			}
		}

		return (prevLastMessage.text !== newLastMessage.text || prevLastMessage.user !== newLastMessage.user);
	}
	catch (error) {
		console.warn("[bga extension] Can't process chat table", { table: chatTable.id, error });
		return false;
	}
};

const getPlayerNameArea = (elt: Element): Element | null => {
	return elt?.querySelector('.playername:not(:has(.playername))') || null;
};

const muteChatAll = (config: Configuration, chatContainer: Element) => {
	try {
		const audioTag = document.getElementById('audiosrc_o_alt_Plop') as HTMLAudioElement | null;
		if (audioTag) {
			audioTag.muted = true;
		}

		const tables = Array.from(chatContainer.querySelectorAll('.chatwindowtype_table'));
		let shouldPlayPlop = false;

		tables.forEach(t => shouldPlayPlop = muteChatTable(config, t) || shouldPlayPlop);

		const prevMessages = Array.from(document.querySelectorAll('.chatwindowpreviewmsg') as NodeListOf<HTMLElement>);

		prevMessages.forEach(prevMsg => {
			const span = getPlayerNameArea(prevMsg);

			if (span) {
				const name = span.innerHTML.trim();

				if (mutedPlayers.includes(name)) {
					prevMsg.style.display = "none";
				}
			}
		});

		if (shouldPlayPlop) {
			setTimeout(playPlop, 1);
		}
	}
	catch (error) {
		console.warn("[bga extension] Can't process chat conversations", error);
	}
};

let chatbarObserver: MutationObserver | undefined;
let audiosourcesObserver: MutationObserver | undefined;

const initChatObserver = (config: Configuration) => {
	mutedPlayers = config.getMutedPlayers();

	waitForObj('#chatbar').then(chatContainer => {
		console.debug('[bga extension] init mute management', mutedPlayers);

		try {
			if (chatbarObserver) {
				chatbarObserver.disconnect();
			}
		} catch (error) {
			console.warn(`[bga extension] can't disconnect previous chatbar observer`);
		}

		let pendingFrame = 0;
		chatbarObserver = new MutationObserver(() => {
			// mutations come in bursts (and our own changes trigger the observer): process them once per frame
			if (!pendingFrame) {
				pendingFrame = requestAnimationFrame(() => {
					pendingFrame = 0;
					muteChatAll(config, chatContainer);
				});
			}
		});
		chatbarObserver.observe(chatContainer, { childList: true, subtree: true });
	});

	waitForObj('#audiosources').then(audioContainer => {
		try {
			if (audiosourcesObserver) {
				audiosourcesObserver.disconnect();
			}
		} catch (error) {
			console.warn(`[bga extension] can't disconnect previous audiosources observer`);
		}

		audiosourcesObserver = new MutationObserver(() => {
			const audioTag = document.getElementById('audiosrc_o_alt_Plop') as HTMLAudioElement | null;
			let extAudioTag = document.getElementById('ext_audiosrc_o_alt_Plop') as HTMLAudioElement | null;

			if (audioTag) {
				audioTag.muted = true;
				audioTag.volume = 0;

				if (!extAudioTag) {
					extAudioTag = document.createElement('audio') as HTMLAudioElement;
					extAudioTag.src = audioTag.src;
					extAudioTag.id = 'ext_audiosrc_o_alt_Plop';
					audioContainer.appendChild(extAudioTag);
				}
			}
		});
		audiosourcesObserver.observe(audioContainer, { childList: true, subtree: true });
	});
};

let titleObserver: MutationObserver | undefined;

const initTitleObserver = () => {
	stopTitleObserver();

	titleObserver = new MutationObserver(() => {
		if (["◢", "◣", "◣", "◤"].includes(document.title.substring(0, 1))) {
			document.title = document.title.substring(2);
		}
	});
	const title = document.querySelector("title");
	if (title) titleObserver.observe(title, { childList: true, subtree: false });
};

const stopTitleObserver = () => {
	if (titleObserver) {
		titleObserver.disconnect();
		titleObserver = undefined;
	}
};

const initGamesObserver = (config: Configuration, gameName: string) => {
	const logsContainer = document.querySelector('#logs');

	if (!logsContainer) {
		return null;
	}

	const filterLog = (elt: Element) => {
		const text = elt.innerHTML;
		if (text && text.indexOf('<!--PNS-->') >= 0 && shouldFilter(text)) {
			elt.classList.add('hidden');
		}
	};

	if (!config.isOnlineMessagesEnabled()) {
		logsContainer.querySelectorAll('.log:not(.hidden)').forEach(filterLog);
	}

	// Only the logs added or changed by the mutations are checked, not the whole history
	const observer = new MutationObserver((mutations) => {
		if (config.isOnlineMessagesEnabled()) {
			return;
		}

		const logs = new Set<Element>();

		mutations.forEach(mutation => {
			const parentLog = (mutation.target as Element).closest?.('.log');
			if (parentLog) {
				logs.add(parentLog);
			}

			mutation.addedNodes.forEach(node => {
				if (node instanceof Element) {
					if (node.matches('.log')) {
						logs.add(node);
					}
					node.querySelectorAll('.log').forEach(log => logs.add(log));
				}
			});
		});

		logs.forEach(log => !log.classList.contains('hidden') && filterLog(log));
	});

	observer.observe(logsContainer, { childList: true, subtree: true });

	const quitToLobby = config.getQuitGameTo() === 'lobby';
	const preventAutoStart = !config.replayWithAutoStart();

	if (quitToLobby || preventAutoStart) {
		// handled by the content script of the top frame (also when the game is not in a frame)
		const navigateTop = (url: string) => window.top?.postMessage({ bgaextNavigate: url }, window.location.origin);

		waitForObj('#page-title').then((actionsContainer) => {
			const setButtons = () => {
				if (quitToLobby) {
					const backButton = actionsContainer.querySelector("#backMetasite_btn");

					if (backButton && backButton.parentNode) {
						// remove all listeners :
						const newButton = backButton.cloneNode(true) as HTMLAnchorElement;
						newButton.id = "backMetasite_btn_ext";
						backButton.parentNode.replaceChild(newButton, backButton);
						// add new href
						newButton.href = `${bgaUrl}/lobby`;
						newButton.target = "_parent";
						newButton.addEventListener("click", () => navigateTop(newButton.href));
					}
				}

				if (preventAutoStart) {
					const replayButton = actionsContainer.querySelector('#createNew_btn');
					if (replayButton && replayButton.parentNode) {
						// remove all listeners :
						const newButton = replayButton.cloneNode(true) as HTMLAnchorElement;
						newButton.id = "createNew_btn_ext";
						replayButton.parentNode.replaceChild(newButton, replayButton);
						// add new href
						newButton.href = `${bgaUrl}/gamepanel?game=${gameName}`;
						newButton.target = "_parent";
						newButton.addEventListener("click", () => navigateTop(newButton.href));
					}
				}
			};

			setButtons();
			const backObserver = new MutationObserver(setButtons);
			backObserver.observe(actionsContainer, { childList: true, subtree: true });
		});
	}

	return observer;
};

export const initGamePanelObserver = (config: Configuration) => {
	const gaminfoElt = document.querySelector(".block-panel-gaminfo");
	const mainElt = document.querySelector("#overall-content");

	if (!gaminfoElt || !mainElt) {
		return null;
	}

	const updateOngoingGameCount = () => {
		// automatic click on start button to start the game
		if (config.autoClickStart()) {
			manageStartButton(mainElt);
		}

		const counterId = "in_progress_games_count";

		const ongoingGameCount = gaminfoElt.querySelectorAll('.bga-table-list-item').length;
		let counter = document.querySelector(`#${counterId}`);

		if (!counter) {
			const titleContainer = gaminfoElt.querySelector('.bga-page-section__title');
			if (!titleContainer) {
				return;
			}

			counter = document.createElement("span");
			counter.id = counterId;
			titleContainer.appendChild(counter);
		}

		const text = `(${ongoingGameCount})`;

		if (counter.getAttribute('data-count') !== text) {
			counter.setAttribute('data-count', text);
			counter.textContent = text;
		}
	}

	const observer = new MutationObserver(updateOngoingGameCount);
	observer.observe(mainElt, { childList: true, subtree: true });
	return observer;
};

const buildOption = (
	title: HTMLElement,
	text: string,
	inputId: string,
	inputValue: string,
	option1: string,
	option2: string,
	toggleFunc: (evt: Event) => void,
): void => {
	const container = document.createElement('div');
	container.className = 'preference_choice';

	const row = document.createElement('div');
	row.className = 'row-data row-data-large';
	container.appendChild(row);

	const label = document.createElement('div');
	label.className = 'row-label';
	label.textContent = text;
	row.appendChild(label);

	const val = document.createElement('div');
	val.className = 'row-value';
	row.appendChild(val);

	const input = document.createElement('select');
	input.id = inputId;
	input.className = 'preference_control';
	input.addEventListener('click', (evt) => evt.stopPropagation());
	input.addEventListener('change', (evt) => evt.isTrusted && toggleFunc(evt));
	val.appendChild(input);

	input.add(new Option(option1, '1', false, inputValue === '1'));
	input.add(new Option(option2, '0', false, inputValue !== '1'));

	title.parentNode!.insertBefore(container, title.nextSibling);
};

const buildOptions = (config: Configuration, gameName: string, gameConfig: GameConfig | undefined, floatingMenu: boolean) => {
	const histoInputs = [
		document.getElementById('preference_global_control_logsSecondColumn'),
		document.getElementById('preference_global_fontrol_logsSecondColumn'),
	].filter((elt): elt is HTMLSelectElement => elt !== null);
	const infobulleInput = document.getElementById('preference_control_200') as HTMLSelectElement | null;
	const mainMenu = document.getElementById('ingame_menu_content');
	const settings = document.getElementById('pagesection_options');

	if (!settings || !mainMenu || !infobulleInput || histoInputs.length !== 2) {
		setTimeout(() => buildOptions(config, gameName, gameConfig, floatingMenu), 500);
		return;
	}

	const mainPrefTitle = mainMenu.getElementsByTagName('h2')[0] as HTMLHeadingElement;
	const secondPrefTitle = settings.getElementsByTagName('h2')[0] as HTMLHeadingElement;

	if (floatingMenu && !isMobile) {
		const isGameFloating = config.isGameFloatingMenu(gameName);
		const isGlobalFloating = config.isGlobalFloatingMenu();

		const checkFloating = (evt: Event) => {
			const value = (evt.target as HTMLSelectElement | null)?.value;
			const isColumnEnabled = value === '1';

			document.body.classList.toggle('logs_on_additional_column', isColumnEnabled);

			if (value === '3') {
				setFloatingRightMenu(config, true);
				config.setGameFloatingMenu(gameName, false);
				config.setGlobalFloatingMenu(true);
			} else if (value === '2') {
				setFloatingRightMenu(config, true);
				config.setGameFloatingMenu(gameName, true);
				config.setGlobalFloatingMenu(false);
			} else {
				setFloatingRightMenu(config, false);
				config.setGameFloatingMenu(gameName, false);
				config.setGlobalFloatingMenu(false);
			}
		};

		histoInputs.forEach((input) => {
			input.add(new Option(i18n('optionFloatingGame'), '2', false, isGameFloating));
			input.add(new Option(i18n('optionFloatingAlways'), '3', false, isGlobalFloating));

			input.addEventListener('change', checkFloating);
			input.addEventListener('click', (evt) => evt.stopPropagation());
		});
	}

	// Add a parameter for left menu
	if (gameConfig && !config.isLeftBarOptionHidden()) {
		const displayMenu = config.isLeftMenuEnabled(gameName) ? '1' : '0';
		const toggleDisplayMenu = () => {
			const enable = !config.isLeftMenuEnabled(gameName);
			config.setLeftMenuEnabled(gameName, enable);
			buildLeftMenu(config, gameConfig, enable);
			buildLeftMenuCss(gameConfig, enable);

			(document.getElementById('cde_menu_1') as HTMLSelectElement).value = enable ? '1' : '0';
			(document.getElementById('cde_menu_2') as HTMLSelectElement).value = enable ? '1' : '0';
		};
		const displayLeftMenuText = i18n('optionLeftMenu');
		buildOption(
			mainPrefTitle,
			displayLeftMenuText,
			'cde_menu_1',
			displayMenu,
			infobulleInput[0]!.textContent as string,
			infobulleInput[1]!.textContent as string,
			toggleDisplayMenu,
		);
		buildOption(
			secondPrefTitle,
			displayLeftMenuText,
			'cde_menu_2',
			displayMenu,
			infobulleInput[0]!.textContent as string,
			infobulleInput[1]!.textContent as string,
			toggleDisplayMenu,
		);
	}
};

const initChatIcon = (config: Configuration) => {
	const chatIconId = 'bga_extension_chat_icon';

	if (!document.getElementById(chatIconId)) {
		waitForObj('.bga-friends-icon').then((friendsElt) => {
			const container = friendsElt.parentNode;

			const chatElt = document.createElement('div');
			chatElt.id = chatIconId;
			chatElt.onclick = () => config.toggleGeneralChatHidden();
			container!.parentNode?.insertBefore(chatElt, container);

			const icon = document.createElement('i');
			icon.className = 'fa fa-comments';
			icon.style.fontSize = '32px';
			icon.style.cursor = 'pointer';
			chatElt.replaceChildren(icon);

			const sepElt = document.createElement('div');
			sepElt.className = 'ml-1 tablet:ml-6';
			container!.parentNode?.insertBefore(sepElt, container);

			setChatStyle(config);
		});
	}
};

const setStyle = (id: string, content: string) => {
	const chatStyleId = id;

	let style = document.getElementById(chatStyleId);

	if (!style) {
		style = document.createElement('style');
		style.id = chatStyleId;
		document.head.appendChild(style);
	}

	style.textContent = content;
}

const setChatStyle = (config: Configuration) => {
	if (config.isGeneralChatHidden()) {
		document.documentElement.classList.add('bgaext_general_chat_hidden');
	} else {
		document.documentElement.classList.remove('bgaext_general_chat_hidden');
	}
};

const setEloStyle = (config: Configuration) => {
	setStyle('bgaext-elo-style', config.getEloStyle());
};

const setBeginnerStatusStyle = (config: Configuration) => {
	setStyle('bgaext-beginner-status-style', config.isBeginnerStatusHidden() ? '.doubletime_infos { display: none; }' : '');
};

export {
	buildMainCss,
	initGamesObserver,
	initChatObserver,
	initTitleObserver,
	stopTitleObserver,
	refreshMutedPlayers,
	initLeftMenu,
	setFloatingRightMenu,
	initBugMessage,
	buildOptions,
	initGameListObserver,
	initChatIcon,
	setChatStyle,
	setEloStyle,
	setBeginnerStatusStyle,
	initDarkMode,
	removeDarkMode,
	displayInformationPopup
};
