import { describe, expect, it } from "vitest";
import { TableController } from "@tanstack/lit-table";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import {
  baseTableFeatures,
  type ColumnDef,
  createColumnHelper,
  getValueFromInfo,
} from "./data-table.ts";

interface SampleRow {
  merchant: string;
  amount: number;
}

function createTestHost(): ReactiveControllerHost {
  const controllers: ReactiveController[] = [];
  return {
    addController(controller) {
      controllers.push(controller);
    },
    removeController(controller) {
      const idx = controllers.indexOf(controller);
      if (idx >= 0) controllers.splice(idx, 1);
    },
    requestUpdate() {},
    updateComplete: Promise.resolve(true),
  };
}

describe("data-table (TanStack Table v9)", () => {
  it("returns raw cell value from getValueFromInfo", () => {
    expect(getValueFromInfo({ getValue: () => "Coffee Shop" })).toBe("Coffee Shop");
  });

  it("builds header groups, rows, and cells using baseTableFeatures and createColumnHelper", () => {
    const columnHelper = createColumnHelper<SampleRow>();
    const columns: ColumnDef<SampleRow>[] = [
      columnHelper.accessor("merchant", {
        id: "merchant",
        header: "Merchant",
        cell: getValueFromInfo,
      }),
      columnHelper.accessor((row) => row.amount * 2, {
        id: "doubledAmount",
        header: "Doubled",
        cell: getValueFromInfo,
      }),
    ];

    const controller = new TableController<typeof baseTableFeatures, SampleRow>(createTestHost());
    const table = controller.table({
      features: baseTableFeatures,
      data: [{ merchant: "Grocer", amount: 12 }],
      columns,
    });

    const headers = table.getHeaderGroups()[0].headers.map((header) => header.id);
    const cells = table
      .getRowModel()
      .rows[0].getAllCells()
      .map((cell) => cell.getValue());

    expect(headers).toEqual(["merchant", "doubledAmount"]);
    expect(cells).toEqual(["Grocer", 24]);
  });
});
