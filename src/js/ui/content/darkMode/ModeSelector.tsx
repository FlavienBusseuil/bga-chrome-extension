import { useState, useEffect, useMemo, useRef } from "preact/hooks";
import Markup from 'preact-markup';

import Configuration from "../../../config/configuration";
import { getGameConfig } from "../../../config/games";
import { getExtensionVersion, isMobile } from "../../../utils/browser";
import { i18n } from "../../../utils/browser/i18n";
import { gameFrameSelector } from "../../../utils/constants";
import { setDarkStyle } from "./darkStyleFunctions";
import { changeDarkBrightness, changeDarkColors } from "./darkColors";

import "../../../../css/darkModeSelector.css";

// The display follows the sliders right away, but the configuration (synced storage, limited number of writes)
// is only saved once the user stops moving them, or when the selector is closed
const useDebouncedSave = (save: () => void, deps: unknown[]) => {
  const pendingSave = useRef<(() => void) | null>(null);

  useEffect(() => {
    pendingSave.current = save;
    const timer = setTimeout(() => {
      pendingSave.current = null;
      save();
    }, 400);
    return () => clearTimeout(timer);
  }, deps);

  useEffect(() => () => pendingSave.current?.(), []);
};
import "../../../../css/modeSelector.css";

// in a page with its own header for the game (replay, table view of the studio), the selector is in this header
// and the game is in a frame of the same origin
const getGameDocuments = () => {
  const frame = document.querySelector<HTMLIFrameElement>(gameFrameSelector);
  return frame?.contentDocument?.body ? [document, frame.contentDocument] : [document];
};

const isGeneralMode = (gameName: string) => {
  return ["general", "studio"].includes(gameName);
}

interface ModeSelectorProps {
  config: Configuration;
  gameName: string;
}

let timer = 0;
let paletteContainer: any;
let paletteCursor: any;
let saturationCursor: any;
let cssCounter = 0;

const HUE_STEP = 18;
const SAT_STEP = 3;
const MULT = isMobile ? 1.5 : 2;

const ModeSelector = (props: ModeSelectorProps) => {
  const { config, gameName } = props;
  const popupConfig = config.getPopupConfiguration();
  // the configuration of the game is loaded before the selector is displayed (see initDarkMode)
  const gameConfiguration = useMemo(() => getGameConfig(gameName), [gameName]);
  const recommendedColor = gameConfiguration?.recommendedColor;
  const [darkMode, setDarkMode] = useState<boolean>();
  const [darkColorHue, setDarkColorHue] = useState(config.getDarkModeColor(gameName, recommendedColor?.hue));
  const [darkColorSaturation, setDarkColorSaturation] = useState(config.getDarkModeSaturation(gameName, recommendedColor?.saturation));
  const [darkModeNative, setDarkModeNative] = useState(config.isDarkModeNative());
  const [brightness, setBrightness] = useState(config.getDarkModeBrightness(gameName));
  const [popupVisible, setPopupVisible] = useState(false);
  const [paletteCursorMoving, setPaletteCursorMoving] = useState(false);
  const [saturationCursorMoving, setSaturationCursorMoving] = useState(false);
  const [formVisible, setFormVisible] = useState(false);
  const [reportDescription, setReportDescription] = useState('');
  const [reportScreenshot, setReportScreenshot] = useState('');
  const [newMessageVisible, setNewMessageVisible] = useState(!isMobile && !isGeneralMode(gameName) && popupConfig.reportMsg);
  const [resultVisible, setResultVisible] = useState(false);

  const generalHue = useMemo(() => config.getDarkModeColor("general"), [config]);
  const generalSat = useMemo(() => config.getDarkModeSaturation("general"), [config]);

  const hideNewMessage = (evt: any) => {
    setNewMessageVisible(false);
    popupConfig.reportMsg = false;
    config.setPopupConfiguration(popupConfig);
    if (evt) {
      evt.preventDefault();
      evt.stopPropagation();
      evt.stopImmediatePropagation();
    }
  }

  useEffect(() => {
    setDarkMode(config.isDarkMode());
  }, []);

  useEffect(() => {
    if (darkMode === undefined) {
      return;
    }

    if (darkMode && darkModeNative) {
      setDarkStyle(gameName, 'native');
    } else if (darkMode) {
      setDarkStyle(gameName, 'on');
    } else {
      setDarkStyle(gameName, 'off');
    }
  }, [gameName, darkMode, darkModeNative]);

  useEffect(() => {
    getGameDocuments().forEach(doc => changeDarkColors(darkColorHue, darkColorSaturation, doc));
  }, [darkColorHue, darkColorSaturation]);

  useDebouncedSave(() => {
    if (darkColorHue === recommendedColor?.hue && darkColorSaturation === recommendedColor?.saturation) {
      config.clearDarkModeColor(gameName);
    } else {
      config.setDarkModeColor(gameName, darkColorHue, darkColorSaturation, Boolean(recommendedColor));
    }
  }, [gameName, darkColorHue, darkColorSaturation]);

  useEffect(() => {
    if (darkModeNative) {
      getGameDocuments().forEach(doc => changeDarkBrightness(100, doc));
    } else if (brightness) {
      getGameDocuments().forEach(doc => changeDarkBrightness(brightness, doc));
    }
  }, [brightness, darkModeNative]);

  useDebouncedSave(() => {
    if (!darkModeNative && brightness) {
      config.setDarkModeBrightness(gameName, brightness);
    }
  }, [gameName, brightness, darkModeNative]);

  useEffect(() => {
    if (popupVisible) {
      setPaletteCursorPosition();
      setSaturationCursorPosition();
    }
  }, [popupVisible, darkColorHue, darkColorSaturation]);

  useEffect(() => {
    if (popupVisible && paletteCursorMoving) {
      document.addEventListener('mousemove', paletteCursorMove);
    }
    if (popupVisible && saturationCursorMoving) {
      document.addEventListener('mousemove', saturationCursorMove);
    }
    document.addEventListener('mouseup', cursorMouseUp);
    return () => {
      document.removeEventListener('mousemove', paletteCursorMove);
      document.removeEventListener('mousemove', saturationCursorMove);
      document.removeEventListener('mouseup', cursorMouseUp);
    };
  });

  const sendBugReport = () => {
    if (reportDescription) {
      const bugType = (isGeneralMode(gameName)) ? 'Bug report (general)' : `Bug report for game "${gameName}"`;
      const msg = `${bugType}\n\n${reportDescription}\n\n${reportScreenshot}\n\nBrowser: ${navigator.userAgent}\n\nExtension version: ${getExtensionVersion()}`;
      const endPoint = '/message/board/add.html';
      const key = new Date().getTime();
      const body = new URLSearchParams({ type: 'group', message: msg, id: 18063230, "dojo.preventCache": key } as any).toString();
      const detail = JSON.stringify({ method: 'POST', endPoint, key, body, type: 'say' });
      document.body.dispatchEvent(new CustomEvent('bga_ext_api_call', { detail }));

      setReportDescription('');
      setReportScreenshot('');
      setResultVisible(true);
      setFormVisible(false);
    }
  }

  const setPaletteCursorPosition = () => {
    paletteCursor = document.getElementById("bgaext_palette_cursor");

    if (paletteCursor) {
      const cursPos = darkColorHue * MULT;

      paletteCursor.style.left = `${cursPos}px`;
      paletteCursor.style.display = "block";
    }
  };

  const setSaturationCursorPosition = () => {
    saturationCursor = document.getElementById("bgaext_saturation_cursor");

    if (saturationCursor) {
      const cursPos = (darkColorSaturation - 4) * SAT_STEP * MULT;

      saturationCursor.style.left = `${cursPos}px`;
      saturationCursor.style.display = "block";
    }
  };

  (window as any).setDarkStyle = (val: boolean) => {
    if (darkMode !== val) {
      toggleDarkMode();
    }
  };

  const toggleDarkModeNative = () => {
    const newDarkModeNative = !darkModeNative;
    setDarkModeNative(newDarkModeNative);
    config.setDarkModeNative(newDarkModeNative);
  }

  const toggleDarkMode = () => {
    const newDarkMode = !darkMode;

    setDarkMode(newDarkMode);
    config.setDarkMode(newDarkMode);

    if (!newDarkMode) {
      setPopupVisible(false);
    }

    if (!newDarkMode) {
      // refresh of the CSS to load the background image that was previously blocked
      const cssName = isGeneralMode(gameName) ? 'common.css' : 'gameserver.css';
      const link = Array.from(document.querySelectorAll("link")).find(l => l.href.indexOf(cssName) > 0)
      if (link) {
        setTimeout(() => link.href = `${link.href.split('?')[0]}?${cssCounter++}`, 100);
        setTimeout(() => link.href = `${link.href.split('?')[0]}?${cssCounter++}`, 1000);
      }
    }
  };

  const paletteCursorMove = (evt: MouseEvent) => {
    const leftEdge = paletteContainer.getBoundingClientRect().left;
    const maxPos = 360 * MULT;
    const pos = Math.min(Math.max(evt.clientX - leftEdge - 10, 0), maxPos);
    const hue = Math.round(pos / MULT);

    console.debug(`[bga extension] set dark color hue: ${hue}`);

    if (timer) {
      window.clearTimeout(timer);
    }
    timer = window.setTimeout(() => setDarkColorHue(hue), 200);

    paletteCursor.style.left = `${pos}px`;
  };

  const saturationCursorMove = (evt: MouseEvent) => {
    const leftEdge = paletteContainer.getBoundingClientRect().left;
    const maxPos = 360 * MULT;
    const pos = Math.min(Math.max(evt.clientX - leftEdge - 10, 0), maxPos);
    const sat = Math.round(pos / SAT_STEP / MULT) + 4;

    console.debug(`[bga extension] set dark color sat: ${sat}`);

    if (timer) {
      window.clearTimeout(timer);
    }
    timer = window.setTimeout(() => setDarkColorSaturation(sat), 200);

    saturationCursor.style.left = `${pos}px`;
  };

  const paletteClick = (evt: MouseEvent) => {
    paletteCursorMoveDown();
    paletteCursorMove(evt);
    cursorMouseUp();
  };

  const saturationClick = (evt: MouseEvent) => {
    saturationCursorMoveDown();
    saturationCursorMove(evt);
    cursorMouseUp();
  };

  const paletteCursorMoveDown = () => {
    paletteContainer = document.getElementById("bgaext_theme_container") as any;
    paletteCursor = document.getElementById("bgaext_palette_cursor") as any;
    setPaletteCursorMoving(true);
  };

  const saturationCursorMoveDown = () => {
    paletteContainer = document.getElementById("bgaext_theme_container") as any;
    saturationCursor = document.getElementById("bgaext_saturation_cursor") as any;
    setSaturationCursorMoving(true);
  };

  const cursorMouseUp = () => {
    setPaletteCursorMoving(false);
    setSaturationCursorMoving(false);
  }

  const togglePopupVisible = () => {
    if (newMessageVisible) {
      hideNewMessage(undefined);
    }
    setFormVisible(false);
    setResultVisible(false);
    setPopupVisible(!popupVisible);
  };

  const getMessageNew = () => {
    if (newMessageVisible) {
      return (
        <div class='bgaext_report_message' onClick={hideNewMessage}>
          <span>
            <i class="fa6 fa6-circle-xmark"></i>
            {i18n('bugReportNew')}
            <i class="fa fa-arrow-right"></i>
          </span>
          <span>({i18n('bugReportNewDetail')})</span>
        </div>
      );
    }

    return <></>;
  };

  const getIcon = () => {
    const style = isGeneralMode(gameName) ? "font-size: 32px; color: var(--header-icons-color); cursor: pointer;" : "font-size: 24px; cursor: pointer;"

    if (darkMode) {
      return (
        <span onClick={toggleDarkMode}>
          {getMessageNew()}
          <i class="fa fa-moon-o" style={style}></i>
        </span>
      );
    }

    return (
      <span onClick={toggleDarkMode}>
        <i class="fa fa-sun-o" style={style}></i>
      </span>
    );
  };

  const getMenuIcon = () => {
    if (!darkMode) {
      return <></>;
    }

    if (gameConfiguration?.customDarkMode && !gameConfiguration?.customDarkMode?.applyGeneralCss) {
      return (
        <span>
          <i class="fa fa-caret-up" style={{ fontSize: '24px', paddingRight: '0.3em', visibility: 'hidden' }}></i>
        </span>
      );
    }

    const style = isGeneralMode(gameName) ? "font-size: 32px; color: var(--header-icons-color); cursor: pointer; padding-right: 0.3em;" : "font-size: 24px; cursor: pointer; padding-right: 0.3em;"
    const icon = popupVisible ? <i class="fa fa-caret-up" style={style}></i> : <i class="fa fa-caret-down" style={style}></i>;

    return (
      <span onClick={togglePopupVisible}>
        {icon}
      </span>
    );
  };

  const getCells = () => {
    const result: preact.JSX.Element[] = [];
    const max = 360 / HUE_STEP;

    result.push(
      <div
        key={`color_start`}
        className="bgaext_palette_cell"
        style={{ background: "hsl(0, 50%, 50%)", width: '8px' }}
        onClick={paletteClick}
        draggable={false}
        onDragStart={() => false}
      />
    );

    for (let i = 0; i < max; i++) {
      const startColor = `hsl(${i * HUE_STEP}, 50%, 50%)`;
      const endColor = `hsl(${(i + 1) * HUE_STEP}, 50%, 50%)`;
      const color = `linear-gradient(90deg, ${startColor}, ${endColor}`
      result.push(
        <div
          key={`color_${i}`}
          className="bgaext_palette_cell"
          style={{ background: color, width: HUE_STEP * MULT }}
          onClick={paletteClick}
          draggable={false}
          onDragStart={() => false}
        />
      );
    }

    result.push(
      <div
        key="color_end"
        className="bgaext_palette_cell"
        style={{ background: "hsl(0, 50%, 50%)", width: '8px' }}
        onClick={paletteClick}
        draggable={false}
        onDragStart={() => false}
      />
    );

    return result;
  };

  const getCursor = () => {
    return (
      <div id="bgaext_palette_cursor" draggable={false} onMouseDown={paletteCursorMoveDown} onDragStart={() => false} />
    );
  };

  const getSaturationCursor = () => {
    return (
      <div id="bgaext_saturation_cursor" draggable={false} onMouseDown={saturationCursorMoveDown} onDragStart={() => false} />
    );
  };

  const setDefColor = () => {
    setDarkColorHue(0);
    setDarkColorSaturation(15);
  };

  const setBlackMode = () => {
    setDarkColorHue(-1);
    setDarkColorSaturation(15);
  };

  const setWebsiteColors = () => {
    setDarkColorHue(generalHue);
    setDarkColorSaturation(generalSat);
  }

  const setRecommanded = () => {
    if (recommendedColor) {
      setDarkColorHue(recommendedColor.hue);
      setDarkColorSaturation(recommendedColor.saturation);
    }
  };

  const getReportForm = () => {
    if (resultVisible) {
      return (
        <div className="forms_container">
          <Markup markup={i18n('bugReportResult')} type='html' trim={false} />
        </div>
      );
    }

    if (formVisible) {
      let updateTimeout: any = 0;

      const updateReportDescription = () => {
        if (updateTimeout) {
          clearTimeout(updateTimeout);
        }
        updateTimeout = setTimeout(() => setReportDescription((document.getElementById('ext-report-desc') as any).value), 100);
      }

      return (
        <>
          <div className="forms_container">
            <span>{i18n('bugReportDescription')}</span>
            <textarea
              id='ext-report-desc'
              value={reportDescription}
              onChange={(evt: any) => setReportDescription(evt.target.value)}
              onInput={updateReportDescription}
            />
            <Markup markup={i18n('bugReportScreenshot')} type='html' trim={false} />
            <input type="text" value={reportScreenshot} onChange={(evt: any) => setReportScreenshot(evt.target.value)} />
          </div>
          <div className="buttons_container">
            <a href="#" className={`bgabutton bgabutton_blue ${reportDescription ? '' : 'disabled'}`} onClick={sendBugReport}>
              {i18n('bugReportButtonSend')}
            </a>
            <a href="#" className="bgabutton bgabutton_blue" onClick={togglePopupVisible}>
              {i18n('bugReportButtonCancel')}
            </a>
          </div >
        </>
      );
    }

    if (darkModeNative) {
      return <></>;
    }

    const brightnessHandler = (evt: any) => evt.target && setBrightness(parseInt((evt.target as any).value));

    return (
      <div className="bgaext_palette_bottom">
        <div class="bgext_range_container">
          <span><i title={i18n("darkBrightnessInfo")} /> {i18n("darkBrightness")} {brightness}%</span>
          <input class="soundVolumeSlider" type="range" min="50" max="100" value={brightness} onChange={brightnessHandler} onInput={brightnessHandler}></input>
        </div>
        {gameName !== "studio" && <a href="#" className="bgabutton bgabutton_blue" onClick={() => setFormVisible(true)}>
          <i class="fa fa-bug"></i>&nbsp;
          {i18n('bugReportButtonCreate')}
        </a>}
      </div>
    );
  };

  const getPalette = () => {
    if (formVisible || resultVisible) {
      return <></>;
    }

    const color1 = `hsl(${darkColorHue}, 4%, 35%)`;
    const color2 = `hsl(${darkColorHue}, 124%, 35%)`;
    const saturationStyle = `background: linear-gradient(90deg, ${color1}, ${color2})`;
    const width = (360 * MULT) + 18;

    const displayResetLink = !isGeneralMode(gameName) && generalHue >= 0 && (darkColorHue !== generalHue || darkColorSaturation !== generalSat);
    const displayRecommandedLink = recommendedColor && (darkColorHue !== recommendedColor.hue || darkColorSaturation !== recommendedColor.saturation);

    const getLeftLink = () => {
      if (displayResetLink) {
        return <a href="#" className="bga-ext-link" onClick={setWebsiteColors}>{i18n("darkColorResetGame")}</a>;
      }
      if (displayRecommandedLink) {
        return <a href="#" className="bga-ext-link" onClick={setRecommanded}>{i18n("darkColorRecommanded")}</a>;
      }
      return <span></span>;
    };

    const getMiddleLink = () => {
      if (displayRecommandedLink && displayResetLink) {
        return <a href="#" className="bga-ext-link" onClick={setRecommanded}>{i18n("darkColorRecommanded")}</a>;
      }
      return <></>;
    }

    const getResetCheckbox = () => {
      if (darkColorHue >= 0) {
        return <span className="bgaext_reset_link" onClick={setBlackMode}>{i18n("darkColorResetMain")}<input type='checkbox' /></span>
      }
      return <span className="bgaext_reset_link" onClick={setDefColor}>{i18n("darkColorResetMain")}<input type='checkbox' checked /></span>
    };

    const getNativeCheckBox = () => {
      return <span className="bgaext_native_link" onClick={toggleDarkModeNative}>
        {i18n("darkModeNative")} {darkModeNative}
        <input type='checkbox' checked={darkModeNative} />
      </span>
    };

    return (
      <div id="bgaext_theme_container" >
        {getNativeCheckBox()}
        <div className="bgaext_palette_body" style={{ width }}>
          {darkColorHue >= 0 && <div className="bgaext_palette" draggable={false} onDragStart={() => false}>
            {getCells()}
            {getCursor()}
          </div>
          }
          {
            darkColorHue >= 0 && <div className="bgaext_saturation_selector" style={saturationStyle} onClick={saturationClick} draggable={false} onDragStart={() => false}>
              {getSaturationCursor()}
            </div>
          }
          <div className="bgaext_palette_bottom">
            {getLeftLink()}
            {getMiddleLink()}
            {getResetCheckbox()}
          </div>
        </div >
      </div >
    );
  };

  const getPopupContent = () => {
    if (popupVisible && darkMode) {
      const titleText = (formVisible || resultVisible) ? i18n('bugReportTitle') : (isGeneralMode(gameName)) ? i18n("darkColorConfigurationMain") : i18n("darkColorConfigurationGame");

      return (
        <div id="bgaext_palette_container" draggable={false} onDragStart={() => false}>
          <h2 class="bgaext_palette_title">{titleText}</h2>
          <div class="bgaext_closeicon" onClick={togglePopupVisible}><i class="fa fa-times-circle" aria-hidden="true"></i></div>
          {getPalette()}
          {getReportForm()}
        </div>
      );
    }

    return <></>;
  };

  return (
    <>
      <span className="bgaext_darkmode">
        {getMenuIcon()}
        {getIcon()}
      </span>
      {getPopupContent()}
    </>
  );
};

export default ModeSelector;