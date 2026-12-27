type Data = Record<string, unknown>;

interface DocRef {
  kind: "doc";
  id: string;
  path: string;
}

interface Query {
  kind: "query";
  collection: string;
  field: string;
  value: unknown;
}

const MAX_ATTEMPTS = 50;

/**
 * In-memory Firestore with real optimistic transactions: when a document or query result read by a
 * transaction changed before the commit, the transaction runs again. That makes concurrency tests
 * meaningful without a Firestore emulator.
 */
export const createFakeFirestore = () => {
  const documents = new Map<string, Data>();
  let nextId = 0;

  const read = (target: DocRef | Query) => {
    if (target.kind === "doc") {
      const data = documents.get(target.path);
      return { exists: data !== undefined, ref: target, data: () => structuredClone(data) };
    }

    const docs = [...documents]
      .filter(([path, data]) => path.startsWith(`${target.collection}/`) && data[target.field] === target.value)
      .map(([path, data]) => ({
        ref: { kind: "doc", path, id: path.slice(target.collection.length + 1) } satisfies DocRef,
        data: () => structuredClone(data),
      }));
    return { docs, empty: docs.length === 0 };
  };

  const fingerprint = (target: DocRef | Query): string => {
    const result = read(target);
    return JSON.stringify(result.docs ? result.docs.map((doc) => [doc.ref.path, doc.data()]) : result.data());
  };

  const firestore = {
    collection: (collection: string) => ({
      doc: (id = `auto-${nextId++}`): DocRef => ({ kind: "doc", id, path: `${collection}/${id}` }),
      where: (field: string, _operator: "==", value: unknown): Query => ({ kind: "query", collection, field, value }),
    }),
    runTransaction: async <T>(callback: (transaction: unknown) => Promise<T>): Promise<T> => {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const reads: Array<[DocRef | Query, string]> = [];
        const writes: Array<() => void> = [];
        const result = await callback({
          get: async (target: DocRef | Query) => {
            if (writes.length > 0) {
              throw new Error("Firestore transactions require all reads to be executed before all writes.");
            }

            reads.push([target, fingerprint(target)]);
            const snapshot = read(target);
            await Promise.resolve();
            return snapshot;
          },
          set: (ref: DocRef, data: Data, options?: { merge?: boolean }) => {
            writes.push(() => documents.set(ref.path, {
              ...(options?.merge ? documents.get(ref.path) : {}),
              ...structuredClone(data),
            }));
          },
        });

        if (reads.every(([target, before]) => fingerprint(target) === before)) {
          writes.forEach((write) => write());
          return result;
        }
      }

      throw new Error("Transaction contention.");
    },
  };

  return {
    firestore,
    /** All documents of a collection, by id. */
    list: (collection: string): Record<string, Data> =>
      Object.fromEntries(
        [...documents]
          .filter(([path]) => path.startsWith(`${collection}/`))
          .map(([path, data]) => [path.slice(collection.length + 1), data]),
      ),
  };
};
