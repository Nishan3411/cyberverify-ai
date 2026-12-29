import { cleanSelection } from "./lib/core.js";

const MENU = "cyberverify-check";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU, title: "Check “%s” with CyberVerify", contexts: ["selection"] });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU) return;
  // Chrome only opens the panel inside the click itself, so this must come before anything asynchronous.
  if (tab?.windowId !== undefined) chrome.sidePanel.open({ windowId: tab.windowId });
  // The panel does the request. The selection never touches the disk: session storage is in memory.
  chrome.storage.session.set({ selection: { text: cleanSelection(info.selectionText), at: Date.now() } });
});
