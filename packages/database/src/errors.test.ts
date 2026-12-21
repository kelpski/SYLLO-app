import { describe, expect, it } from "vitest";
import { RepositoryError, classifyDbCode, isRepositoryError, unwrap, unwrapMaybe } from "./errors";

describe("errors", () => {
  it("classifies Postgres and PostgREST codes", () => {
    expect(classifyDbCode("23505")).toBe("conflict");
    expect(classifyDbCode("42501")).toBe("forbidden");
    expect(classifyDbCode("23514")).toBe("validation");
    expect(classifyDbCode("23503")).toBe("invalid_reference");
    expect(classifyDbCode("PGRST116")).toBe("not_found");
    expect(classifyDbCode(undefined, "TypeError: fetch failed")).toBe("network");
    expect(classifyDbCode("XX000")).toBe("unknown");
  });

  it("unwrap returns data or throws a typed error", () => {
    expect(unwrap({ data: [1, 2], error: null }, "op")).toEqual([1, 2]);
    try {
      unwrap({ data: null, error: { message: "duplicate key", code: "23505" } }, "tasks.create");
      expect.unreachable();
    } catch (error) {
      expect(isRepositoryError(error)).toBe(true);
      expect((error as RepositoryError).code).toBe("conflict");
      expect((error as RepositoryError).dbCode).toBe("23505");
      expect((error as RepositoryError).operation).toBe("tasks.create");
    }
    expect(() => unwrap({ data: null, error: null }, "op")).toThrowError(RepositoryError);
    expect(unwrapMaybe({ data: null, error: null }, "op")).toBeNull();
  });
});
