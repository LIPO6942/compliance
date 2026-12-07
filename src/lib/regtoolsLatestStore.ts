import type { Firestore } from "firebase/firestore";

export interface LatestRegtoolsClient {
  identifiant: string;
  name: string;
  normName: string;
  agence: string;
  portfolio: string;
  monthKey: string;
  riskLevel?: string;
}

export interface LatestRegtoolsSnapshotMeta {
  fileName: string;
  uploadedAt: string;
  totalRows: number;
  totalClients: number;
  chunkCount: number;
}

function normalizeClientScreeningName(name: string): string {
  if (!name) return "";
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extrait la liste dédupliquée des clients à partir d'un export brut RegTools.
 */
export function extractUniqueClientsFromRegtoolsRows(
  rows: any[],
  fileName: string = "Dernier fichier RegTools",
  idColOverride?: string
): LatestRegtoolsClient[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const keys = Object.keys(rows[0] || {});
  const idCol =
    (idColOverride && keys.includes(idColOverride) ? idColOverride : "") ||
    keys.find((k) => /^identifiant$|^id$|^identifier$|^matricule$/i.test(k)) ||
    keys.find((k) => /identif|matricule|cin/i.test(k)) ||
    "identifier";

  const nameCol =
    keys.find((k) => /^name$|^nom$|^nom_client$|^client$/i.test(k)) ||
    keys.find((k) => /nom|name|client|souscripteur/i.test(k) && !/num|n_|code|id|type|form/i.test(k)) ||
    "name";

  const riskCol = keys.find((k) => /risk.*level|niveau.*risque/i.test(k)) || "riskLevel";
  const entityTypeCol = keys.find((k) => /^type$|entity.*type|profile.*type/i.test(k)) || "type";

  const map = new Map<string, LatestRegtoolsClient>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const rawName = String(row[nameCol] || row["name"] || row["NOM_CLIENT"] || row["nom"] || "").trim();
    const rawId = String(row[idCol] || row["identifier"] || row["Identifiant"] || row["CIN"] || "").trim();
    if (!rawName) continue;

    const norm = normalizeClientScreeningName(rawName);
    if (!norm) continue;

    const uniqueKey = `${norm}_${rawId.toUpperCase()}`;
    if (!map.has(uniqueKey)) {
      const rType = String(row[entityTypeCol] || "").trim();
      const riskLevel = String(row[riskCol] || "").trim();
      map.set(uniqueKey, {
        identifiant: rawId || "N/A",
        name: rawName,
        normName: norm,
        agence: rType ? `Profil ${rType}` : "RegTools KYC",
        portfolio: "REGTOOLS",
        monthKey: fileName,
        riskLevel: riskLevel || undefined,
      });
    }
  }

  return Array.from(map.values());
}

const CHUNK_SIZE = 4500;

/**
 * Enregistre dans Firestore un instantané compact du dernier fichier RegTools complet
 * pour que le cross-filtrage CNLCT s'appuie toujours sur la base RegTools la plus récente.
 */
export async function saveLatestRegtoolsSnapshot(
  db: Firestore,
  rows: any[],
  fileName: string,
  idColOverride?: string
): Promise<LatestRegtoolsSnapshotMeta | null> {
  const clients = extractUniqueClientsFromRegtoolsRows(rows, fileName, idColOverride);
  if (clients.length === 0) return null;

  const { doc, setDoc, collection, getDocs, deleteDoc } = await import("firebase/firestore");

  // Convertir en tuples légers [id, name, agence, riskLevel] pour rester très en deçà de 1 Mo/document
  const tuples = clients.map((c) => [c.identifiant, c.name, c.agence, c.riskLevel || ""]);
  const chunks: (typeof tuples)[] = [];
  for (let i = 0; i < tuples.length; i += CHUNK_SIZE) {
    chunks.push(tuples.slice(i, i + CHUNK_SIZE));
  }

  // Nettoyer les anciens chunks par paquets de 15
  const oldSnap = await getDocs(collection(db, "regtoolsLatest", "master", "chunks"));
  if (!oldSnap.empty) {
    const oldDocs = oldSnap.docs;
    for (let i = 0; i < oldDocs.length; i += 15) {
      await Promise.all(oldDocs.slice(i, i + 15).map((d) => deleteDoc(d.ref)));
    }
  }

  // Écrire les nouveaux chunks par paquets de 10 pour éviter la saturation Firestore sur gros fichiers (>300k lignes)
  for (let i = 0; i < chunks.length; i += 10) {
    await Promise.all(
      chunks.slice(i, i + 10).map((chunk, offset) => {
        const idx = i + offset;
        return setDoc(doc(db, "regtoolsLatest", "master", "chunks", `chunk_${idx}`), {
          index: idx,
          rows: JSON.stringify(chunk),
        });
      })
    );
  }

  const meta: LatestRegtoolsSnapshotMeta = {
    fileName: fileName || "Export RegTools",
    uploadedAt: new Date().toISOString(),
    totalRows: rows.length,
    totalClients: clients.length,
    chunkCount: chunks.length,
  };

  await setDoc(doc(db, "regtoolsLatest", "master"), meta);
  return meta;
}

/**
 * Charge depuis Firestore le dernier fichier RegTools indexé.
 */
export async function loadLatestRegtoolsSnapshot(db: Firestore): Promise<{
  meta: LatestRegtoolsSnapshotMeta | null;
  clients: LatestRegtoolsClient[];
}> {
  const { doc, getDoc, collection, getDocs } = await import("firebase/firestore");
  const masterSnap = await getDoc(doc(db, "regtoolsLatest", "master"));
  if (!masterSnap.exists()) {
    return { meta: null, clients: [] };
  }

  const meta = masterSnap.data() as LatestRegtoolsSnapshotMeta;
  const chunksSnap = await getDocs(collection(db, "regtoolsLatest", "master", "chunks"));
  const orderedChunks = chunksSnap.docs
    .map((d) => d.data() as { index: number; rows: string })
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  const clients: LatestRegtoolsClient[] = [];
  for (const chunk of orderedChunks) {
    try {
      const tuples = JSON.parse(chunk.rows) as [string, string, string?, string?][];
      for (const t of tuples) {
        const name = t[1] || "";
        clients.push({
          identifiant: t[0] || "N/A",
          name,
          normName: normalizeClientScreeningName(name),
          agence: t[2] || "RegTools KYC",
          portfolio: "REGTOOLS",
          monthKey: meta.fileName,
          riskLevel: t[3] || undefined,
        });
      }
    } catch (e) {
      console.warn("[regtoolsLatestStore] Erreur parsing chunk:", e);
    }
  }

  return { meta, clients };
}
