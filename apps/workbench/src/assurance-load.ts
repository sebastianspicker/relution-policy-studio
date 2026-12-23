import type {AssuranceCatalogBundle, AssuranceCatalogLoadResult, AssuranceSnapshotIndex} from 'rexp-studio/browser';
import {request} from './api';

/** The catalogue of a snapshot (the newest without a digest) with the list of snapshots; throws when it is unavailable. */
export async function loadAssurance(
  snapshot: string,
): Promise<{catalog: AssuranceCatalogBundle; snapshots: AssuranceSnapshotIndex}> {
  const query = snapshot ? '?snapshotDigest=' + encodeURIComponent(snapshot) : '';
  const [catalog, snapshots] = await Promise.all([
    request<AssuranceCatalogLoadResult>('/api/assurance/catalog' + query),
    request<AssuranceSnapshotIndex>('/api/assurance/snapshots'),
  ]);
  if (catalog.status !== 'available') throw new Error(catalog.error);
  return {catalog, snapshots};
}
