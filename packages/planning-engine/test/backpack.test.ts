import { describe, expect, it } from "vitest";
import { buildBackpack, detectItemsInText, subjectDefaultItems } from "../src";

describe("smart backpack", () => {
  it("detects items in LV and EN instructions", () => {
    expect(detectItemsInText("Paņemt kalkulatoru un darba burtnīcu")).toEqual(["calculator", "workbook"]);
    expect(detectItemsInText("Bring a calculator and the printed worksheet")).toEqual(["calculator", "printedWorksheet"]);
    expect(detectItemsInText("Līdzi sporta forma un maiņas apavi")).toEqual(["sportsClothes", "indoorShoes"]);
    expect(detectItemsInText("Mākslas piederumi: otas, krāsas")).toEqual(["artSupplies"]);
    expect(detectItemsInText("Izlasīt 3. nodaļu")).toEqual([]);
  });

  it("subject defaults", () => {
    expect(subjectDefaultItems("Sports un veselība")).toEqual(["sportsClothes", "sportsShoes"]);
    expect(subjectDefaultItems("Matemātika")).toEqual(["calculator"]);
    expect(subjectDefaultItems("Latviešu valoda")).toEqual([]);
  });

  it("builds a de-duplicated checklist with reasons", () => {
    const items = buildBackpack({
      date: "2026-12-22",
      lessons: [
        { subjectId: "math", subjectName: "Matemātika" },
        { subjectId: "pe", subjectName: "Sports" },
        { subjectId: "phys", subjectName: "Fizika" },
      ],
      tasks: [{ id: "t1", subjectId: "math", text: "Darba burtnīcā 5. uzd., vajadzēs kalkulatoru" }],
      recurring: [{ label: "Pusdienu karte", weekdays: [1, 2, 3, 4, 5] }, { item: "swimwear", weekdays: [4] }, { item: "headphones", subjectId: "it" }],
    });
    const calc = items.find((i) => i.item.key === "backpack.item.calculator")!;
    expect(calc.subjectIds).toEqual(["math", "phys"]);
    expect(calc.taskIds).toEqual(["t1"]);
    expect(calc.reasons.map((r) => r.key)).toEqual(["backpack.reason.lesson", "backpack.reason.lesson", "backpack.reason.task"]);
    expect(items.some((i) => i.item.key === "backpack.item.sportsClothes")).toBe(true);
    expect(items.some((i) => i.item.key === "backpack.item.workbook")).toBe(true);
    expect(items.find((i) => i.label === "Pusdienu karte")!.item).toEqual({ key: "backpack.item.custom", params: { label: "Pusdienu karte" } });
    expect(items.some((i) => i.item.key === "backpack.item.swimwear")).toBe(false); // Tuesday
    expect(items.some((i) => i.item.key === "backpack.item.headphones")).toBe(false); // no IT lesson
    expect(items.filter((i) => i.item.key === "backpack.item.subjectMaterials")).toHaveLength(3);
    expect(items.at(-1)!.item.key).toBe("backpack.item.subjectMaterials");
  });

  it("empty day", () => {
    expect(buildBackpack({ date: "2026-12-26", lessons: [] })).toEqual([]);
  });
});
