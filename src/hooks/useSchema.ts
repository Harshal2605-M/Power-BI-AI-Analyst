import { useCallback, useState } from 'react';
import type { PbixParsedData } from '../services/pbixParser';
import type {
  DateIntelligenceMetadata,
  MeasureMetadata,
  RelationshipMetadata,
  SchemaMetadata,
  SchemaTable
} from '../types/powerbi';

function computeDisconnectedTables(
  tables: SchemaTable[],
  relationships: RelationshipMetadata[]
): string[] {
  const connected = new Set<string>();
  for (const rel of relationships) {
    if (rel.isInternalDateRel) continue;
    if (rel.fromTable) connected.add(rel.fromTable);
    if (rel.toTable) connected.add(rel.toTable);
  }
  return tables
    .filter(
      (t) =>
        t.name &&
        !t.name.startsWith('LocalDateTable_') &&
        !t.name.startsWith('DateTableTemplate_') &&
        !connected.has(t.name)
    )
    .map((t) => t.name);
}

export function useSchema(apiFetch: (path: string, options?: RequestInit) => Promise<Response>) {
  const [schema, setSchema] = useState<SchemaMetadata | null>(null);
  const [liveTables, setLiveTables] = useState<SchemaTable[]>([]);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  const fetchLiveSchema = useCallback(async () => {
    setSchemaLoading(true);
    setSchemaError(null);
    try {
      const res = await apiFetch('/api/schema');
      if (!res.ok) {
        let errText = `Failed to load schema (HTTP ${res.status})`;
        try {
          const errJson = await res.json();
          if (typeof errJson?.error === 'string') errText = errJson.error;
        } catch {
          // ignore parse error
        }
        setSchemaError(errText);
        return;
      }

      const raw = (await res.json()) as Record<string, unknown>;
      const rawTables = Array.isArray(raw.tables) ? (raw.tables as SchemaTable[]) : [];
      const userTables: SchemaTable[] = rawTables
        .filter(
          (t) =>
            t &&
            t.name &&
            !t.name.startsWith('LocalDateTable_') &&
            !t.name.startsWith('DateTableTemplate_')
        )
        .map((t) => ({
          ...t,
          columns: Array.isArray(t.columns) ? t.columns : [],
          fields: (Array.isArray(t.columns) ? t.columns : []).map((c) => ({
            name: c.name,
            key: c.dataType || 'Dimension'
          }))
        }));

      const measures = Array.isArray(raw.measures) ? (raw.measures as MeasureMetadata[]) : [];
      const relationships = Array.isArray(raw.relationships)
        ? (raw.relationships as RelationshipMetadata[]).filter((r) => !r.isInternalDateRel)
        : [];
      const dateIntelligence =
        raw.dateIntelligence && typeof raw.dateIntelligence === 'object'
          ? (raw.dateIntelligence as DateIntelligenceMetadata)
          : undefined;

      const relSummary = raw.relationshipSummary as
        | { disconnectedUserTables?: string[] }
        | undefined;
      const disconnectedTables = Array.isArray(relSummary?.disconnectedUserTables)
        ? relSummary.disconnectedUserTables
        : computeDisconnectedTables(userTables, relationships);

      const discoveryWarnings = Array.isArray(raw.discoveryWarnings)
        ? (raw.discoveryWarnings as string[])
        : [];

      const normalized: SchemaMetadata = {
        tables: userTables,
        measures,
        relationships,
        disconnectedTables,
        dateIntelligence,
        discoveryWarnings,
        dataSource: typeof raw.dataSource === 'string' ? raw.dataSource : undefined
      };

      setSchema(normalized);
      setLiveTables(userTables);
    } catch (err: unknown) {
      setSchemaError(err instanceof Error ? err.message : 'Unable to reach /api/schema');
    } finally {
      setSchemaLoading(false);
    }
  }, [apiFetch]);

  const setExtractedPbixSchema = useCallback((data: PbixParsedData) => {
    const userTables: SchemaTable[] = data.tables
      .filter((t) => !t.isHidden)
      .map((t) => ({
        name: t.name,
        isHidden: t.isHidden,
        columns: t.columns.map((c) => ({
          name: c.name,
          dataType: c.dataType || 'Dimension'
        })),
        fields: t.columns.map((c) => ({
          name: c.name,
          key: c.dataType || 'Dimension'
        }))
      }));

    const measures: MeasureMetadata[] = data.measures.map((m) => ({
      name: m.name,
      tableName: m.tableName,
      expression: m.expression,
      description: m.description
    }));

    const relationships: RelationshipMetadata[] = data.relationships.map((r) => ({
      fromTable: r.fromTable,
      fromColumn: r.fromColumn,
      toTable: r.toTable,
      toColumn: r.toColumn,
      isActive: r.isActive
    }));

    setSchema({
      tables: userTables,
      measures,
      relationships,
      disconnectedTables: computeDisconnectedTables(userTables, relationships)
    });
    setLiveTables(userTables);
    setSchemaError(null);
  }, []);

  const clearSchema = useCallback(() => {
    setSchema(null);
    setLiveTables([]);
    setSchemaError(null);
  }, []);

  return {
    schema,
    liveTables,
    schemaLoading,
    schemaError,
    fetchLiveSchema,
    setExtractedPbixSchema,
    clearSchema
  };
}
