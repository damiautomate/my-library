import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");

function resolveTsFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return pathToFileURL(c).href;
    }
  }
  return null;
}

const VIRTUAL_PREFIX = "ml-mock:";

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") {
    return { url: `${VIRTUAL_PREFIX}server-only`, shortCircuit: true };
  }
  if (
    specifier === "firebase/firestore" ||
    specifier === "firebase/auth" ||
    specifier === "@/lib/firebase/client" ||
    specifier === "@/lib/firebase/admin" ||
    specifier === "firebase-admin/firestore" ||
    specifier === "next/server"
  ) {
    return { url: `${VIRTUAL_PREFIX}${specifier}`, shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    const resolved = resolveTsFile(path.join(SRC, specifier.slice(2)));
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL?.startsWith("file:")
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const candidate = path.resolve(parentDir, specifier);
    // Redirect relative firebase client/admin imports to mocks as well
    if (
      candidate === path.join(SRC, "lib", "firebase", "client") ||
      candidate === path.join(SRC, "lib", "firebase", "client.ts")
    ) {
      return { url: `${VIRTUAL_PREFIX}@/lib/firebase/client`, shortCircuit: true };
    }
    if (
      candidate === path.join(SRC, "lib", "firebase", "admin") ||
      candidate === path.join(SRC, "lib", "firebase", "admin.ts")
    ) {
      return { url: `${VIRTUAL_PREFIX}@/lib/firebase/admin`, shortCircuit: true };
    }
    const resolved = resolveTsFile(candidate);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (!url.startsWith(VIRTUAL_PREFIX)) {
    return nextLoad(url, context);
  }
  const key = url.slice(VIRTUAL_PREFIX.length);
  if (key === "server-only") {
    return { format: "module", source: "export default {};", shortCircuit: true };
  }
  if (key === "firebase/firestore") {
    return {
      format: "module",
      shortCircuit: true,
      source: `
        const rec = () => globalThis.__ML_TEST_MOCKS__?.firestore;
        export const Timestamp = { now: () => ({ _type: "timestamp", toMillis: () => Date.now() }) };
        export const Unsubscribe = undefined;
        export const QueryConstraint = undefined;
        export const serverTimestamp = () => ({ _type: "serverTimestamp" });
        export const arrayUnion = (...items) => ({ _type: "arrayUnion", items });
        export const arrayRemove = (...items) => ({ _type: "arrayRemove", items });
        export const increment = (n) => ({ _type: "increment", n });
        export const collection = (_db, col) => ({ _col: col });
        export const doc = (_db, col, id) => ({ _col: col, _id: id ?? "auto_id", path: col + "/" + (id ?? "auto_id") });
        export const where = (field, op, value) => ({ _where: [field, op, value] });
        export const orderBy = (field, dir) => ({ _orderBy: [field, dir] });
        export const query = (target, ...constraints) => ({ _query: target, constraints });
        export const getDoc = async (ref) => rec()?.getDoc ? rec().getDoc(ref) : { exists: () => false, data: () => undefined };
        export const getDocs = async (q) => rec()?.getDocs ? rec().getDocs(q) : { docs: [] };
        export const setDoc = async (ref, data, opts) => rec()?.setDoc?.(ref, data, opts);
        export const updateDoc = async (ref, data) => rec()?.updateDoc?.(ref, data);
        export const addDoc = async (col, data) => rec()?.addDoc ? rec().addDoc(col, data) : { id: "new_doc_id" };
        export const deleteDoc = async (ref) => rec()?.deleteDoc?.(ref);
        export const onSnapshot = (refOrQuery, onNext, onErr) => {
          rec()?.onSnapshot?.(refOrQuery, onNext, onErr);
          return () => {};
        };
      `,
    };
  }
  if (key === "firebase/auth") {
    return {
      format: "module",
      shortCircuit: true,
      source: `
        export const onIdTokenChanged = (_auth, cb) => {
          globalThis.__ML_TEST_MOCKS__?.registerIdTokenCb?.(cb);
          return () => {};
        };
      `,
    };
  }
  if (key === "@/lib/firebase/client") {
    return {
      format: "module",
      shortCircuit: true,
      source: `
        export const db = { _mockDb: true };
        export const auth = {
          get currentUser() {
            return globalThis.__ML_TEST_MOCKS__?.currentUser ?? null;
          }
        };
      `,
    };
  }
  if (key === "@/lib/firebase/admin") {
    return {
      format: "module",
      shortCircuit: true,
      source: `
        const makeDocRef = (col, id) => {
          const fullPath = col + "/" + id;
          return {
            id,
            path: fullPath,
            get: async () => {
              const mocks = globalThis.__ML_TEST_MOCKS__;
              if (mocks?.adminDocGet) return mocks.adminDocGet(fullPath);
              return mocks?.adminGetDoc?.(col, id) ?? { id, exists: false, data: () => undefined };
            },
            set: async (data, opts) => {
              const mocks = globalThis.__ML_TEST_MOCKS__;
              if (mocks?.adminDocSet) return mocks.adminDocSet(fullPath, data, opts);
            },
            update: async (data) => {
              const mocks = globalThis.__ML_TEST_MOCKS__;
              if (mocks?.adminDocUpdate) return mocks.adminDocUpdate(fullPath, data);
            },
            delete: async () => {
              const mocks = globalThis.__ML_TEST_MOCKS__;
              if (mocks?.adminDocDelete) return mocks.adminDocDelete(fullPath);
            },
          };
        };
        const makeQuery = (col, state = { wheres: [], orderBys: [], selects: [], limitVal: null, cursor: null }) => ({
          doc: (id) => makeDocRef(col, id),
          where: (field, op, value) =>
            makeQuery(col, { ...state, wheres: [...state.wheres, { field, op, value }] }),
          orderBy: (field, dir = "asc") =>
            makeQuery(col, { ...state, orderBys: [...state.orderBys, { field, dir }] }),
          select: (...fields) =>
            makeQuery(col, { ...state, selects: fields }),
          limit: (n) =>
            makeQuery(col, { ...state, limitVal: n }),
          startAfter: (cursor) =>
            makeQuery(col, { ...state, cursor }),
          get: async () => {
            const mocks = globalThis.__ML_TEST_MOCKS__;
            if (mocks?.adminQuery) return mocks.adminQuery(col, state);
            return { docs: [], empty: true };
          },
        });
        export const adminAuth = {
          verifyIdToken: async (tok) => globalThis.__ML_TEST_MOCKS__?.adminVerifyIdToken?.(tok),
        };
        export const adminDb = {
          collection: (col) => makeQuery(col),
          doc: (fullPath) => {
            const idx = fullPath.indexOf("/");
            const col = idx >= 0 ? fullPath.slice(0, idx) : fullPath;
            const id = idx >= 0 ? fullPath.slice(idx + 1) : "";
            return makeDocRef(col, id);
          },
          getAll: async (...refs) => {
            const mocks = globalThis.__ML_TEST_MOCKS__;
            if (mocks?.adminGetAll) return mocks.adminGetAll(refs);
            return Promise.all(refs.map((r) => r.get()));
          },
          runTransaction: async (fn) => {
            const tx = {
              get: async (ref) => ref.get(),
              set: (ref, data, opts) => ref.set(data, opts),
              update: (ref, data) => ref.update(data),
            };
            return fn(tx);
          },
        };
      `,
    };
  }
  if (key === "firebase-admin/firestore") {
    return {
      format: "module",
      shortCircuit: true,
      source: `
        export const FieldValue = {
          serverTimestamp: () => ({ _type: "serverTimestamp" }),
          arrayUnion: (...items) => ({ _type: "arrayUnion", items }),
          arrayRemove: (...items) => ({ _type: "arrayRemove", items }),
          increment: (n) => ({ _type: "increment", n }),
        };
        export const FieldPath = {
          documentId: () => "__name__",
        };
      `,
    };
  }
  if (key === "next/server") {
    return {
      format: "module",
      shortCircuit: true,
      source: `
        export class NextResponse {
          constructor(body, init = {}) {
            this.body = body;
            this.status = init.status ?? 200;
            this.headers = new Headers(init.headers ?? {});
          }
          async json() { return typeof this.body === "string" ? JSON.parse(this.body) : this.body; }
          static json(data, init = {}) {
            return new NextResponse(data, init);
          }
        }
        export class NextRequest {}
      `,
    };
  }
  return nextLoad(url, context);
}
