#!/usr/bin/env node
/**
 * Generates `src/types.ts` in the same shape as `supabase gen types typescript`
 * by introspecting a PostgreSQL database with psql — no Docker required.
 *
 * Usually run through the DB test runner, which builds a throwaway cluster:
 *   pnpm --filter @syllo/database gen:types
 * or against any database (connection via the standard PG* env vars / DATABASE_URL):
 *   DATABASE_URL=postgresql://… node scripts/gen-types.mjs > src/types.ts
 *
 * With Docker + the Supabase CLI available, `pnpm --filter @syllo/database gen:types:supabase`
 * produces the equivalent file from the official generator.
 */
import { execFileSync } from "node:child_process";

const SCHEMA = "public";
const POSTGREST_VERSION = "13.0.5";

const query = String.raw`
with
cols as (
  select c.relname as table_name, a.attname as name, a.attnum,
         not a.attnotnull as nullable,
         (a.atthasdef or a.attidentity <> '') as has_default,
         a.attgenerated = 's' as generated,
         t.typname as type_name, t.typtype as type_kind, tn.nspname as type_schema,
         et.typname as elem_name, et.typtype as elem_kind, a.attndims > 0 or t.typcategory = 'A' as is_array
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_type t on t.oid = a.atttypid
  join pg_namespace tn on tn.oid = t.typnamespace
  left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
  where n.nspname = '${SCHEMA}' and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
),
uniques as (
  select con.conrelid, con.conkey from pg_constraint con where con.contype in ('p', 'u')
  union all
  select i.indrelid, i.indkey::int2[] from pg_index i where i.indisunique and i.indpred is null
),
fks as (
  select src.relname as table_name, con.conname as name,
         array(select a.attname from unnest(con.conkey) with ordinality k(n, o)
               join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o) as columns,
         dst.relname as referenced_relation,
         array(select a.attname from unnest(con.confkey) with ordinality k(n, o)
               join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o) as referenced_columns,
         exists (select 1 from uniques u where u.conrelid = con.conrelid
                   and (select array_agg(x order by x) from unnest(u.conkey) x) = (select array_agg(x order by x) from unnest(con.conkey) x)) as one_to_one
  from pg_constraint con
  join pg_class src on src.oid = con.conrelid
  join pg_namespace sn on sn.oid = src.relnamespace
  join pg_class dst on dst.oid = con.confrelid
  join pg_namespace dn on dn.oid = dst.relnamespace
  where con.contype = 'f' and sn.nspname = '${SCHEMA}' and dn.nspname = '${SCHEMA}'
),
enums as (
  select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder) as values
  from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = '${SCHEMA}' group by t.typname
),
funcs as (
  select p.proname as name, p.proretset as returns_set,
         rt.typname as ret_name, rt.typtype as ret_kind, rtn.nspname as ret_schema,
         ret_rel.relname as ret_table,
         coalesce((
           select json_agg(json_build_object(
                    'name', p.proargnames[i + 1],
                    'type_name', at.typname, 'type_kind', at.typtype,
                    'elem_name', aet.typname, 'is_array', at.typcategory = 'A',
                    'has_default', i >= p.pronargs - p.pronargdefaults) order by i)
           from generate_subscripts(p.proargtypes::oid[], 1) as i
           join pg_type at on at.oid = (p.proargtypes::oid[])[i]
           left join pg_type aet on aet.oid = at.typelem and at.typcategory = 'A'
         ), '[]'::json) as args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_type rt on rt.oid = p.prorettype
  join pg_namespace rtn on rtn.oid = rt.typnamespace
  left join pg_class ret_rel on ret_rel.oid = rt.typrelid and ret_rel.relkind in ('r', 'p')
  where n.nspname = '${SCHEMA}' and p.prokind = 'f' and rt.typname <> 'trigger'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
)
select json_build_object(
  'columns', (select json_agg(cols order by table_name, name) from cols),
  'fks', coalesce((select json_agg(fks order by table_name, name) from fks), '[]'::json),
  'enums', coalesce((select json_agg(enums order by name) from enums), '[]'::json),
  'funcs', coalesce((select json_agg(funcs order by name) from funcs), '[]'::json)
)`;

const psql = process.env.DATABASE_PSQL || "psql";
const args = ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", query];
if (process.env.DATABASE_URL) args.unshift(process.env.DATABASE_URL);
const meta = JSON.parse(execFileSync(psql, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

const enumNames = new Set(meta.enums.map((e) => e.name));

function scalar(name, kind) {
  if (kind === "e" && enumNames.has(name)) return `Database["${SCHEMA}"]["Enums"]["${name}"]`;
  switch (name) {
    case "bool":
      return "boolean";
    case "int2":
    case "int4":
    case "int8":
    case "float4":
    case "float8":
    case "numeric":
      return "number";
    case "json":
    case "jsonb":
      return "Json";
    case "void":
      return "undefined";
    case "record":
      return "Record<string, unknown>";
    default:
      return "string";
  }
}

function tsType(c) {
  if (c.is_array) return `${scalar(c.elem_name ?? c.type_name.replace(/^_/, ""), c.elem_kind ?? (enumNames.has(c.type_name.replace(/^_/, "")) ? "e" : "b"))}[]`;
  return scalar(c.type_name, c.type_kind);
}

const tables = new Map();
for (const c of meta.columns) {
  if (!tables.has(c.table_name)) tables.set(c.table_name, []);
  tables.get(c.table_name).push(c);
}

// document_chunks.embedding (pgvector) only exists where the extension is available —
// always on Supabase, not on the plain-Postgres test cluster. Type it as on Supabase.
const chunks = tables.get("document_chunks");
if (chunks && !chunks.some((c) => c.name === "embedding")) {
  chunks.push({ table_name: "document_chunks", name: "embedding", nullable: true, has_default: false,
    generated: false, type_name: "vector", type_kind: "b", is_array: false });
  chunks.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const I = (n) => "  ".repeat(n);
const out = [];
out.push(`// Generated by packages/database/scripts/gen-types.mjs (supabase gen types format). Do not edit by hand.
// Regenerate: pnpm --filter @syllo/database gen:types

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "${POSTGREST_VERSION}"
  }
  ${SCHEMA}: {
    Tables: {`);

for (const [table, columns] of tables) {
  out.push(`${I(3)}${table}: {`);
  out.push(`${I(4)}Row: {`);
  for (const c of columns) out.push(`${I(5)}${c.name}: ${tsType(c)}${c.nullable ? " | null" : ""}`);
  out.push(`${I(4)}}`);
  for (const mode of ["Insert", "Update"]) {
    out.push(`${I(4)}${mode}: {`);
    for (const c of columns) {
      if (c.generated) {
        out.push(`${I(5)}${c.name}?: never`);
        continue;
      }
      const optional = mode === "Update" || c.nullable || c.has_default;
      out.push(`${I(5)}${c.name}${optional ? "?" : ""}: ${tsType(c)}${c.nullable ? " | null" : ""}`);
    }
    out.push(`${I(4)}}`);
  }
  const rels = meta.fks.filter((f) => f.table_name === table);
  if (rels.length === 0) {
    out.push(`${I(4)}Relationships: []`);
  } else {
    out.push(`${I(4)}Relationships: [`);
    for (const f of rels) {
      out.push(`${I(5)}{`);
      out.push(`${I(6)}foreignKeyName: "${f.name}"`);
      out.push(`${I(6)}columns: [${f.columns.map((x) => `"${x}"`).join(", ")}]`);
      out.push(`${I(6)}isOneToOne: ${f.one_to_one}`);
      out.push(`${I(6)}referencedRelation: "${f.referenced_relation}"`);
      out.push(`${I(6)}referencedColumns: [${f.referenced_columns.map((x) => `"${x}"`).join(", ")}]`);
      out.push(`${I(5)}},`);
    }
    out.push(`${I(4)}]`);
  }
  out.push(`${I(3)}}`);
}
out.push(`${I(2)}}`);
out.push(`${I(2)}Views: {
      [_ in never]: never
    }
    Functions: {`);

for (const f of meta.funcs) {
  out.push(`${I(3)}${f.name}: {`);
  if (f.args.length === 0) {
    out.push(`${I(4)}Args: never`);
  } else {
    out.push(`${I(4)}Args: {`);
    for (const a of f.args) {
      const t = a.is_array
        ? `${scalar(a.elem_name, enumNames.has(a.elem_name) ? "e" : "b")}[]`
        : scalar(a.type_name, a.type_kind);
      out.push(`${I(5)}${a.name}${a.has_default ? "?" : ""}: ${t}`);
    }
    out.push(`${I(4)}}`);
  }
  if (f.ret_table) {
    const cols = tables.get(f.ret_table) ?? [];
    out.push(`${I(4)}Returns: {`);
    for (const c of cols) out.push(`${I(5)}${c.name}: ${tsType(c)}${c.nullable ? " | null" : ""}`);
    out.push(`${I(4)}}${f.returns_set ? "[]" : ""}`);
    out.push(`${I(4)}SetofOptions: {`);
    out.push(`${I(5)}from: "*"`);
    out.push(`${I(5)}to: "${f.ret_table}"`);
    out.push(`${I(5)}isOneToOne: ${!f.returns_set}`);
    out.push(`${I(5)}isSetofReturn: ${f.returns_set}`);
    out.push(`${I(4)}}`);
  } else {
    const t = scalar(f.ret_name, f.ret_kind);
    out.push(`${I(4)}Returns: ${t}${f.returns_set ? "[]" : ""}`);
  }
  out.push(`${I(3)}}`);
}
out.push(`${I(2)}}`);
out.push(`${I(2)}Enums: {`);
for (const e of meta.enums) {
  out.push(`${I(3)}${e.name}:`);
  e.values.forEach((v, i) => out.push(`${I(4)}| "${v}"${i === e.values.length - 1 ? "" : ""}`));
}
out.push(`${I(2)}}`);
out.push(`${I(2)}CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  ${SCHEMA}: {
    Enums: {`);
for (const e of meta.enums) {
  out.push(`${I(3)}${e.name}: [${e.values.map((v) => `"${v}"`).join(", ")}],`);
}
out.push(`${I(2)}},
  },
} as const`);

process.stdout.write(out.join("\n") + "\n");
