import { MODULE_ID } from "../rules.mjs";

/**
 * Workshop project images (copied from cpr-hq's socket.mjs, T301): stored in the world's data folder, directly when
 * the user may upload files, otherwise through the active GM over this module's socket.
 */

const SOCKET = `module.${MODULE_ID}`;
/** Where uploaded project images go. */
const IMAGE_DIR = () => `worlds/${game.world.id}/${MODULE_ID}`;
/** Largest image (as a data URL) a player may send through the GM. Images are shrunk before sending. */
const IMAGE_LIMIT = 3 * 1024 * 1024;
const TIMEOUT = 30000;

/** Requests this client is waiting on: id -> resolve. */
const waiting = new Map();

async function uploadImage(dataUrl, name) {
  const dir = IMAGE_DIR();
  try { await foundry.applications.apps.FilePicker.implementation.createDirectory("data", dir, {}); }
  catch(err) { /* Already there. */ }
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], name, { type: blob.type });
  const result = await foundry.applications.apps.FilePicker.implementation.upload("data", dir, file, {}, { notify: false });
  return result?.path ?? null;
}

/** Active GM: store an image for a player who can't upload files. */
async function uploadImageAsGM({ dataUrl, name }, userId) {
  if ( !game.users.get(userId) || (typeof dataUrl !== "string") || !dataUrl.startsWith("data:image/") ) return null;
  if ( (dataUrl.length > IMAGE_LIMIT) || !/^ws-[A-Za-z0-9]+\.webp$/.test(String(name)) ) return null;
  return uploadImage(dataUrl, name);
}

async function onMessage(message) {
  if ( message?.type === "uploadImage" ) {
    if ( !game.users.activeGM?.isSelf ) return;
    const userId = message.userId;
    const path = await uploadImageAsGM(message, userId).catch(err => {
      console.error(`${MODULE_ID} | image upload failed`, err);
      return null;
    });
    game.socket.emit(SOCKET, { type: "imageStored", id: message.id, to: userId, path });
  }
  else if ( (message?.type === "imageStored") && (message.to === game.user.id) ) {
    waiting.get(message.id)?.(message.path ?? null);
    waiting.delete(message.id);
  }
}

/**
 * Store an image file in the world's data folder and return its path: directly when this user may upload, otherwise
 * through the GM. Large images are scaled down (longest side 1280px) first.
 */
export async function storeImage(file) {
  const dataUrl = await shrinkImage(file, 1280);
  const name = `ws-${foundry.utils.randomID(8)}.webp`;
  if ( game.user.can("FILES_UPLOAD") ) return uploadImage(dataUrl, name);
  if ( !game.users.activeGM ) {
    ui.notifications.warn("PCLIFE.workshop.imageNoGM", { localize: true });
    return null;
  }
  const id = foundry.utils.randomID();
  return new Promise(resolve => {
    waiting.set(id, resolve);
    setTimeout(() => { if ( waiting.delete(id) ) resolve(null); }, TIMEOUT);
    game.socket.emit(SOCKET, { type: "uploadImage", id, dataUrl, name, userId: game.user.id });
  });
}

async function shrinkImage(file, max) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.85);
}

/** ready: listen on the module socket. */
export function registerImageSocket() {
  game.socket.on(SOCKET, onMessage);
}
