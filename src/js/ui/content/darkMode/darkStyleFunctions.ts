import { isNumber } from "../../../utils/misc/isNumber";
import { waitForObj } from "../../../utils/misc/wait";
import { hexToRgb } from "../../../utils/misc/colors";
import { gameFrameContainerSelector } from "../../../utils/constants";
import { getGameConfig, getGameStyle, hasPageScript, loadGameConfig } from "../../../config/games";
import { PlayerData, getPlayersData, getPlayersPossibleColors } from "../players";
import { createStyle, getFile, getDarkStyle, saveDarkStyle, DarkStyle, cookieName } from "./darkStyleCommonFunctions";

const pageInfo = window.location.pathname.substring(1).split("/");
const cssContents: Record<string, string> = {};

let themeStyleComponent: HTMLStyleElement;
let gameStyleComponent: HTMLStyleElement;
let playersStyleComponent: HTMLStyleElement;
let cssList: string[] = ["native_theme/general.css", "dark_theme/background.css", "dark_theme/common.css", "dark_theme/chat.css", "dark_theme/icons.css", "dark_theme/game.css"];
let gameName: string = "general";
let mode: string = "general";

if (pageInfo.length >= 2 && isNumber(pageInfo[0] as string)) {
  mode = pageInfo[1] as string;
  gameName = mode;
} else if (pageInfo[0] === "tutorial") {
  mode = window.location.search.substring(1).split('&').find(p => p.startsWith('game'))?.split('=')[1] ?? 'general';
  gameName = mode;
} else if (pageInfo[0] === "archive") {
  mode = "archive";
} else {
  // General mode (website)
  cssList = ["native_theme/general.css", "dark_theme/background.css", "dark_theme/common.css", "dark_theme/chat.css", "dark_theme/icons.css", "dark_theme/general.css"];
}

// the replays are displayed in an html page (/archive/archive/frame.html in the iframe of /tablereplay)
const isHtmlPage = mode !== "archive" && pageInfo[pageInfo.length - 1]?.endsWith('.html');

const _injectGamePageScript = async () => {
  // must be done as soon as possible to be executed before the game script
  if (!(await hasPageScript(gameName)) || document.getElementById('ext_game_script')) {
    return;
  }

  console.debug(`[bga extension] load ${gameName} page script`);
  const script = document.createElement('script');
  script.id = 'ext_game_script';
  script.src = chrome.runtime.getURL(`/games/${gameName}.js`);
  (document.head || document.documentElement).appendChild(script);
};

if (mode !== "archive" && !isHtmlPage) {
  _injectGamePageScript();
}

const _init = async () => {
  const fileContentsTask = Promise.all(cssList.map(file => getFile(file)));

  if (mode === "archive") {
    const elt: any = await waitForObj('[href*="table="]');
    gameName = elt.href.substring(elt.href.lastIndexOf('/') + 1).split('?')[0];
    _injectGamePageScript();
  }

  // the configuration of the game may have been updated since the release of the extension
  await loadGameConfig(gameName);

  const fileContents = await fileContentsTask;
  fileContents.forEach(({ file, content }) => cssContents[file] = content);
};

_init().then(() => {
  themeStyleComponent = createStyle();
  if (!isHtmlPage) {
    _setDarkStyleIfActivated();
  }

  if (gameName !== 'general') {
    const gameStyleFile = `${gameName}.css`;
    const gameStyle = cssContents[gameStyleFile];

    gameStyleComponent = createStyle('bgaext-game-style');
    playersStyleComponent = createStyle('bgaext-players-style');

    if (gameStyle !== undefined) {
      gameStyleComponent.textContent = gameStyle;
      return;
    }

    getGameStyle(gameName).then(content => {
      cssContents[gameStyleFile] = content ?? "";
      gameStyleComponent.textContent = cssContents[gameStyleFile];
    });
  }
});

const _hexToRgb = (hex: string) => {
  var result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? `rgb(${parseInt(result[1] as string, 16)}, ${parseInt(result[2] as string, 16)}, ${parseInt(result[3] as string, 16)})` : hex;
};

const _getDarkColorsStyle = (playersData: PlayerData[]) => {
  const getDeclaration = (color: string) => {
    return `[color="${color}"], [style*=";color:${color}"], [style*=";color: ${color}"], [style*="; color:${color}"], [style*="; color: ${color}"], [style^="color:${color}"], [style^="color: ${color}"]`
  }

  const getDeclarations = (color: string, managePlayerLink?: boolean) => {
    const colorRgb = _hexToRgb(color);
    const colorUp = color.toUpperCase();

    const declaration = [getDeclaration(color), getDeclaration(colorRgb)];

    if (color !== colorUp) {
      declaration.push(getDeclaration(colorUp))
    }

    if (managePlayerLink) {
      declaration.push(`.player-name a[style^="color: ${color}"]`);
      declaration.push(`.playername[style^="color:${color}"]`);
      declaration.push(`.playername[style^="color: ${color}"]`);

      declaration.push(`.player-name a[style^="color: ${colorRgb}"]`);
      declaration.push(`.playername[style^="color:${colorRgb}"]`);
      declaration.push(`.playername[style^="color: ${colorRgb}"]`);

      if (color !== colorUp) {
        declaration.push(`.player-name a[style^="color: ${colorUp}"]`);
        declaration.push(`.playername[style^="color:${colorUp}"]`);
        declaration.push(`.playername[style^="color: ${colorUp}"]`);
      }
    }

    return declaration.join(', ');
  };

  const colorsMapFiltered = playersData.filter(p => p.darkColor);
  const mappingStyle = colorsMapFiltered.length ? colorsMapFiltered.map(p => {
    return `${getDeclarations(p.color)} { color: ${p.darkColor} !important; }`;
  }).join(" ") : "";

  const colorsToEnlightFiltered = playersData.filter(p => p.darkEnlight);
  const enlightStyle = colorsToEnlightFiltered.length
    ? `${colorsToEnlightFiltered.map((p) => getDeclarations(p.color, true)).join(', ')} { text-shadow: var(--text-w-shadow) !important; }`
    : "";

  const playerColorsCss = playersData.filter(p => p.id).map(p => {
    if (p.darkEnlight) {
      return `.ext_player_${p.id} { color: ${p.color} !important; text-shadow: var(--text-w-shadow)!important; }`;
    }
    return `.ext_player_${p.id} { color: ${p.darkColor || p.color} !important; }`;
  }).join(" ");

  return `${mappingStyle} ${enlightStyle} ${playerColorsCss}`;
};

const _checkContent = (elt: any, text: string) => {
  const toSearch = text.trim().toLowerCase();
  const eltContent = elt.innerText.trim().toLowerCase();

  if (eltContent.startsWith(toSearch) || eltContent.endsWith(toSearch)) {
    return true;
  }

  const beforeText = getComputedStyle(elt, ':before').getPropertyValue('content') || '';
  if (beforeText.trim().replace('"', '').toLowerCase().startsWith(toSearch)) {
    return true;
  }

  return false;
};

let playersColorRun = 0;

const _setPlayersColor = (query: string | undefined, playersData: PlayerData[], run = ++playersColorRun, tries = 120) => {
  if (query && run === playersColorRun) {
    const elements = document.querySelectorAll(query);

    let ok = false;
    elements.forEach((elt: any) => {
      const data = playersData.find(p => _checkContent(elt, p.name));
      if (data) {
        elt.classList.add(`ext_player_${data.id}`);
        ok = true;
      }
    });

    if (!ok && tries > 0) {
      setTimeout(() => _setPlayersColor(query, playersData, run, tries - 1), 250);
      return;
    }
  }
};

const _getCssPath = (file: string) => {
  const links = document.querySelectorAll('link[rel="stylesheet"]');

  for (const link of links) {
    const href = link.getAttribute('href');

    if (href && href.endsWith(file)) {
      const cssUrl = (link as any).href as string;
      return cssUrl.replace(file, '');
    }
  }

  return '';
};

const _getDefaultBackgroundStyle = (src: HTMLElement) => {
  const backStyle = getComputedStyle(src).background;
  return (backStyle.indexOf('img/layout/back-main') > 0 || backStyle.indexOf('none') >= 0 || backStyle.indexOf('base64') >= 0) ? undefined : backStyle;
};

const _copyDefaultBackgroundStyle = (overlay: HTMLElement, cssPath: string, attempt: number) => {
  const backStyle = _getDefaultBackgroundStyle(document.documentElement) || _getDefaultBackgroundStyle(document.body) || _getDefaultBackgroundStyle(document.querySelector('#overall-content') || document.body);

  if (backStyle) {
    const absoluteCssString = backStyle.replace(/url\(['"]?([^'"]+)['"]?\)/g, (match, relPath) => {
      try {
        const absoluteUrl = new URL(relPath, cssPath).href;
        return `url("${absoluteUrl}")`;
      } catch (e) {
        return match;
      }
    });
    overlay.style.background = absoluteCssString;
  } else if (attempt < 20) {
    setTimeout(() => _copyDefaultBackgroundStyle(overlay, cssPath, attempt + 1), 100);
  }
};

const _addInvertOverlay = (cssPath: string) => {
  waitForObj('#overall-content').then(overallContent => {
    const overlay = document.createElement("DIV");
    overlay.className = `bgaext_overlay`;
    _copyDefaultBackgroundStyle(overlay, cssPath, 0);
    overallContent.insertBefore(overlay, overallContent.firstChild);
  });
};

const _setDarkStyleIfActivated = () => {
  waitForObj('#overall-content', 5000).then(() => {
    const config = getGameConfig(gameName);
    const hasCssVars = Boolean(config?.cssVars || config?.rootCssVars);
    const hasOverlay = Boolean(config?.overlay);

    if (hasCssVars || hasOverlay) {
      const cssPath = _getCssPath(`${gameName}.css`);
      console.debug(`[bga extension] ${gameName} css path is '${cssPath}'`);

      if (hasCssVars) {
        Object.entries(config?.cssVars ?? {}).forEach(([name, img]) => document.body.style.setProperty(name, `url(${cssPath}${img})`));
        Object.entries(config?.rootCssVars ?? {}).forEach(([name, img]) => document.documentElement.style.setProperty(name, `url(${cssPath}${img})`));
      } else {
        document.body.style.setProperty("--ext-game-back", `url(${cssPath}img/background.jpg)`);
      }
      hasOverlay && _addInvertOverlay(cssPath)
    }

  }).finally(() => {
    const darkMode = getDarkStyle();

    if (darkMode === 'on') {
      _setDarkStyle();
    } else {
      _setNativeStyle();
    }

    _manageHtmlTag();
    _initClassObserver();
  });
};

const _applyDarkStyleForGame = () => {
  const config = getGameConfig(gameName);
  const applyGeneralCss = !(config?.customDarkMode) || config.customDarkMode?.applyGeneralCss;
  const backStyle = applyGeneralCss && config?.customBack === true ? "" : cssContents["dark_theme/background.css"];

  console.debug(`[bga extension] applying dark style for game`, { gameName, applyGeneralCss, backStyle: backStyle !== "" });

  themeStyleComponent.textContent = applyGeneralCss
    ? `${backStyle}${cssContents["dark_theme/icons.css"]}${cssContents["dark_theme/common.css"]}${cssContents["dark_theme/chat.css"]}${cssContents["dark_theme/game.css"]}`
    : `${cssContents["dark_theme/icons.css"]}${cssContents["dark_theme/chat.css"]}`;

  getPlayersData(config?.twoTeams || false).then(playersData => {
    console.debug("[bga extension] players data", playersData);

    const toRgb = (color: string) => {
      const val = hexToRgb(color);
      return val ? `rgb(${val.r}, ${val.g}, ${val.b})` : color;
    }

    const getRule = (rule: string, d: PlayerData, i: number) => {
      return rule.replace('{{player_id}}', d.id.toString())
        .replace('{{player_index}}', i.toString())
        .replace('{{player_color}}', d.color.substring(1))
        .replace('{{player_color_cap}}', d.color.substring(1).toUpperCase())
        .replace("{{player_color_rgb}}", toRgb(d.color))
        .replace('{{player_index_1}}', (i + 1).toString());
    }

    const possibleColors = [...playersData, ...getPlayersPossibleColors(gameName)];
    const colorsStyle = _getDarkColorsStyle(possibleColors);
    const backStyle = config?.playersBack?.map((rule: string) => {
      return playersData.filter(d => d.darkColor && d.darkColor !== d.color).map((d, i) => {
        const ruleName = getRule(rule, d, i);
        return `${ruleName} { background-color: ${d.darkColor}!important; }`;
      });
    }).flat().join(' ') || '';
    const borderStyle = config?.playersBorder?.map((rule: string) => {
      return playersData.map((d, i) => {
        if (d.darkColor && d.darkColor !== d.color) {
          const ruleName = getRule(rule, d, i);
          return `${ruleName} { border-color: ${d.darkColor}!important; }`;
        }
        return undefined;
      }).filter(d => d);
    }).flat().join(' ') || '';
    const outlineStyle = config?.playersOutline?.map((rule: string) => {
      return playersData.map((d, i) => {
        if (d.darkColor && d.darkColor !== d.color) {
          const ruleName = getRule(rule, d, i);
          return `${ruleName} { outline-color: ${d.darkColor}!important; }`;
        }
        return undefined;
      }).filter(d => d);
    }).flat().join(' ') || '';
    const textStyle = config?.playersTextColor?.map((rule: string) => {
      return playersData.map((d, i) => {
        const ruleName = getRule(rule, d, i);
        const enlightRule = d.darkEnlight ? 'text-shadow: var(--text-w-shadow) !important;' : '';
        return `${ruleName} { color: ${d.darkColor || d.color}!important;${enlightRule} }`;
      });
    }).flat().join(' ') || '';

    playersStyleComponent.textContent = `${colorsStyle}${backStyle}${borderStyle}${outlineStyle}${textStyle}`;

    _setPlayersColor(config?.customPlayerStyle, playersData);
  });
}

const _setDarkStyle = () => {
  console.log(`[bga extension] set dark mode for ${mode}`);

  if (['general', 'studio'].includes(gameName)) {
    themeStyleComponent.textContent = `${cssContents["dark_theme/background.css"]}${cssContents["dark_theme/icons.css"]}${cssContents["dark_theme/common.css"]}${cssContents["dark_theme/chat.css"]}${cssContents["dark_theme/general.css"]}`;
  } else {
    _applyDarkStyleForGame();
  }
};

const _setNativeStyle = () => {
  console.log(`[bga extension] set native mode for ${mode}`);

  const generalStyle = cssContents["native_theme/general.css"] as string;
  const iconStyle = cssContents["dark_theme/icons.css"] as string;

  if (themeStyleComponent) {
    themeStyleComponent.textContent = `${generalStyle}${iconStyle}`;
  }

  if (playersStyleComponent) {
    playersStyleComponent.textContent = '';
  }
};

let _manageHtmlTagTimeout: any = 0;

// Follow BGA's theme only when the user uses its switch: BGA can also apply its own theme by itself
// (preference applied at load, preference of another device...) and that must not change the extension's setting.
// The switch is a <div role="button"> on the website and a <button> in the games: listen to the mouse and the keyboard.
// The listener runs before BGA's one (capture phase), so it waits for BGA to change the color scheme of the page.
let _colorSchemeBeforeAction = '';
const _bgaThemeObserver = new MutationObserver(() => {
  // the "style" attribute can change for other reasons
  if (document.documentElement.style.colorScheme === _colorSchemeBeforeAction) {
    return;
  }
  _bgaThemeObserver.disconnect();
  console.info("[bga extension] The BGA switch has been used to change the theme");
  (window as any).setDarkStyle?.(document.documentElement.style.colorScheme === 'dark');
});

const _onBgaTogglerAction = (evt: Event) => {
  if (evt instanceof KeyboardEvent && evt.key !== 'Enter' && evt.key !== ' ') {
    return;
  }
  if (!(evt.target as Element | null)?.closest?.('.bga-dark-mode-toggler')) {
    return;
  }
  // a new action replaces the previous one if BGA hasn't changed the theme for it
  _bgaThemeObserver.disconnect();
  _colorSchemeBeforeAction = document.documentElement.style.colorScheme;
  _bgaThemeObserver.observe(document.documentElement, { attributeFilter: ['style'] });
};
document.addEventListener('click', _onBgaTogglerAction, true);
document.addEventListener('keydown', _onBgaTogglerAction, true);

// when the page has its own header for the game (replay, table view of the studio), the selector is in this header
// (top frame) and not in the game frame: the game frame follows its choice
if (mode !== "general" && window.frameElement?.closest(gameFrameContainerSelector)) {
  window.addEventListener('storage', (evt) => {
    if (evt.key !== cookieName || !themeStyleComponent || document.getElementById('bga_extension_dark_mode_icon')) {
      return;
    }
    if (getDarkStyle() === 'on') {
      _setDarkStyle();
    } else {
      _setNativeStyle();
    }
    _manageHtmlTag();
  });
}

const _manageHtmlTag = () => {
  // ensure that the "bgaext_dark" class is well placed for games that used to manage their own dark mode like "Concept"
  // if the game try to remove the class "bgaext_dark", it put it back immediately

  try {
    const theme = document.documentElement.dataset.theme;
    const config = gameName ? getGameConfig(gameName) : undefined;
    const customDarkClass = config?.customDarkMode?.className;
    const classesList = Array.isArray(config?.customBack) ? config.customBack : undefined;

    if (classesList) {
      // "!class": when the html tag doesn't have the class (e.g. a background turned off by a preference of the game)
      if (classesList.find(c => c.startsWith("!") ? !document.documentElement.classList.contains(c.substring(1)) : document.documentElement.classList.contains(c))) {
        if (!document.documentElement.classList.contains("bgaext_cust_back")) {
          document.documentElement.classList.add("bgaext_cust_back");
        }
      } else if (document.documentElement.classList.contains("bgaext_cust_back")) {
        document.documentElement.classList.remove("bgaext_cust_back");
      }
    } else if (config?.customBack && !document.documentElement.classList.contains("bgaext_cust_back")) {
      document.documentElement.classList.add("bgaext_cust_back");
    }

    const darkMode = getDarkStyle();

    if (darkMode === 'native' || (darkMode === 'on' && config?.customDarkMode?.applyGeneralCss === false)) {
      if (theme !== 'dark') {
        document.documentElement.dataset.theme = 'dark';
      }

      if (!document.documentElement.classList.contains("dark")) {
        document.documentElement.classList.add("dark");
      }

      if (document.documentElement.classList.contains("bgaext_dark")) {
        document.documentElement.classList.remove("bgaext_dark");
      }
    } else if (darkMode === 'on') {
      if (theme !== 'dark') {
        document.documentElement.dataset.theme = 'dark';
      }

      if (document.documentElement.classList.contains("dark") && config?.customDarkMode?.className !== "dark") {
        document.documentElement.classList.remove("dark");
      }

      if (!document.documentElement.classList.contains("bgaext_dark")) {
        document.documentElement.classList.add("bgaext_dark");
      }
      if (customDarkClass && !document.documentElement.classList.contains(customDarkClass)) {
        document.documentElement.classList.add(customDarkClass);
      }

      if (gameName && !config?.customPanel && !document.documentElement.classList.contains("darkpanel")) {
        document.documentElement.classList.add("darkpanel");
      }
    } else {
      if (theme !== 'light') {
        document.documentElement.dataset.theme = 'light';
      }
      if (document.documentElement.classList.contains("dark")) {
        document.documentElement.classList.remove("dark");
      }
      if (document.documentElement.classList.contains("bgaext_dark")) {
        document.documentElement.classList.remove("bgaext_dark");
      }
      if (customDarkClass && document.documentElement.classList.contains(customDarkClass)) {
        document.documentElement.classList.remove(customDarkClass);
      }
      if (document.documentElement.classList.contains("darkpanel")) {
        document.documentElement.classList.remove("darkpanel");
      }
    }
  }
  catch (error) {
    console.error("[bga extension] Error in dark mode observer", error);
  }
};

const _initClassObserver = () => {
  const observer = new MutationObserver(() => {
    if (_manageHtmlTagTimeout) {
      clearTimeout(_manageHtmlTagTimeout);
    }
    _manageHtmlTagTimeout = setTimeout(_manageHtmlTag, 100);
  });
  observer.observe(document.documentElement, { attributes: true });
  return observer;
};

export const setDarkStyle = (newGameName: string, newDarkMode: DarkStyle) => {
  // the selector of a game in a page of the website (header of the replay page) keeps the style of the website
  if (mode !== "general" || ['general', 'studio'].includes(newGameName)) {
    gameName = newGameName;
  }
  console.log(`[bga extension] set dark style to ${newDarkMode} for ${newGameName}`);

  const darkMode = getDarkStyle();

  if (darkMode !== newDarkMode) {
    saveDarkStyle(newDarkMode);

    if (newDarkMode === 'on') {
      _setDarkStyle();
    } else {
      _setNativeStyle();
    }

    _manageHtmlTag();
  }
};