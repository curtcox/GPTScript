/* The Share and QR dialogs. Saving to HashBin from the QR dialog comes back to it, to show the shorter link. */
import { createQrDialog, createShareDialog } from './kit.mjs';

/** getURL: the current document's address. openSave opens the HashBin panel, and closeSave closes it.
 * onScan(outcome): open what a scanned code leads to. closeMenu: put away the menu these are opened from. */
export function mountSharing({ config, urlState, getSnapshot, getURL, openSave, closeSave, onScan, closeMenu }) {
  let savingForQr = false;
  const share = createShareDialog({ urlState, getSnapshot, onSave: openSave });
  const qr = createQrDialog({
    config,
    urlState,
    onLoad: onScan,
    onSave() {
      savingForQr = true;
      qr.dialog.close();
      return openSave();
    },
  });
  document.getElementById('share-open').onclick = () => { closeMenu(); share.open(); };
  document.getElementById('qr-open').onclick = () => { closeMenu(); qr.open(getURL()); };

  return {
    /** The document now has this link. */
    saved(link) {
      qr.setLink(link);
      if (!savingForQr) return;
      closeSave();
      qr.open(link);
    },
    /** The HashBin panel closed, whether or not it saved. */
    saveClosed() { savingForQr = false; },
  };
}
