// Browser-origin device registration. The private signer is structured-cloned
// as a nonextractable CryptoKey, never serialized; its use is per operation.
const DB = "sa-kr-owner-device-v1";
const STORE = "devices";
const HEX = /^[a-f0-9]{64}$/;
const JWK = /^[A-Za-z0-9_-]{43}$/;
const abort = () => { throw new DOMException("Inactive owner view", "AbortError"); };
const requireActive = active => { if (!active()) abort(); };

async function fingerprint(crypto, pub) {
  if (pub?.kty !== "EC" || pub.crv !== "P-256" || !JWK.test(pub.x) || !JWK.test(pub.y)) throw new Error("device_key");
  const bytes = new TextEncoder().encode(JSON.stringify(["EC", "P-256", pub.x, pub.y]));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map(x => x.toString(16).padStart(2, "0")).join("");
}

function open(dbFactory) {
  return new Promise((resolve, reject) => {
    const req = dbFactory.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(new Error("device_storage"));
  });
}
async function operation(dbFactory, ownerId, mode, action) {
  const db = await open(dbFactory);
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE), ownerId);
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(new Error("device_storage"));
    });
  } finally { db.close(); }
}

async function validated(crypto, value) {
  if (!value) return null;
  const { key, publicJwk, keyId } = value;
  if (key?.type !== "private" || key?.extractable !== false || key.algorithm?.name !== "ECDSA"
      || key.algorithm.namedCurve !== "P-256" || key.usages?.length !== 1 || key.usages[0] !== "sign"
      || !HEX.test(keyId) || await fingerprint(crypto, publicJwk) !== keyId) throw new Error("device_key");
  return value;
}

export function krOwnerDevices(crypto, indexedDB) {
  return {
    async load(ownerId, active) {
      requireActive(active);
      const key = await operation(indexedDB, ownerId, "readonly", (store, id) => store.get(id));
      requireActive(active);
      return validated(crypto, key);
    },
    async enroll(ownerId, active) {
      const current = await this.load(ownerId, active);
      if (current) return current;
      const pair = await crypto.subtle.generateKey({ name:"ECDSA", namedCurve:"P-256" }, false, ["sign", "verify"]);
      const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
      const publicJwk = { kty, crv, x, y };
      const record = await validated(crypto, { key:pair.privateKey, publicJwk, keyId:await fingerprint(crypto, publicJwk) });
      requireActive(active);
      try {
        // add (not put) means a second tab cannot silently replace an approved signer.
        await operation(indexedDB, ownerId, "readwrite", (store,id) => {
          requireActive(active);
          return store.add(record,id);
        });
      } catch (error) {
        const winner = await this.load(ownerId, active);
        if (!winner) throw error;
        return winner;
      }
      return this.load(ownerId, active);
    },
  };
}
