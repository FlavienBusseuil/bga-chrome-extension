export const bgaUrl = "https://boardgamearena.com";
export const bgaDataUrl = "https://x.boardgamearena.net/data/";
export const bgaAvatarUrl = `${bgaDataUrl}avatar/`;
export const bgaGameMediaUrl = `${bgaDataUrl}gamemedia/`;
export const bgaExtensionSignature = "bgachromeext";

// New layout of the pages of a game (replay, table view of the studio...): the game is in a frame of this container,
// whose bar is hidden, and the page has its own header (created after the frame), with the selector of the extension
export const gameFrameContainerSelector = ".bga-archive-shell, .bga-tableview-frame";
export const gameFrameSelector = ".bga-archive-shell iframe, .bga-tableview-frame iframe";
export const gameHeaderSelector = ".bga-archive-topbar, .bga-tableview-topbar";
