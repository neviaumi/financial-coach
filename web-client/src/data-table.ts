import { css, html, LitElement, nothing } from "lit";
import { prefixedElementName } from "@/prefixed-element-name.ts";
import { customElement, property } from "lit/decorators.js";
import {
  type ColumnDef as _ColumnDef,
  createColumnHelper as _createColumnHelper,
  flexRender,
  type RowData,
  TableController,
  tableFeatures,
} from "@tanstack/lit-table";
import { withWAStyles } from "@/wa-styles.ts";

const elementName = prefixedElementName<"data-table">("data-table");

export const baseTableFeatures = tableFeatures({});
export type BaseTableFeatures = typeof baseTableFeatures;

export function getValueFromInfo(info: { getValue: () => unknown }) {
  return info.getValue();
}

export function createColumnHelper<TData extends RowData>() {
  return _createColumnHelper<BaseTableFeatures, TData>();
}

export type ColumnDef<TData extends RowData, TValue = any> = _ColumnDef<
  BaseTableFeatures,
  TData,
  TValue
>;

@customElement(elementName)
export class DataTableElement<TData extends RowData> extends LitElement {
  static override styles = withWAStyles(css`
    tbody tr td {
      align-content: center;
    }
  `);

  @property({ type: Array })
  data: TData[] = [];

  @property({ type: Array })
  columns: ColumnDef<TData>[] = [];

  @property({ attribute: false })
  calculateRowTitle: (row: TData) => string = () => "";
  private tableController = new TableController<BaseTableFeatures, TData>(this);
  override render() {
    const table = this.tableController.table({
      features: baseTableFeatures,
      data: this.data,
      columns: this.columns,
    });
    return html`
      <table>
        <thead>
          ${table.getHeaderGroups().map(
            (headerGroup) => html`
              <tr>
                ${headerGroup.headers.map(
                  (header) => html`
                    <th part="header cell">
                      ${
                        header.isPlaceholder
                          ? nothing
                          : flexRender(header.column.columnDef.header, header.getContext())
                      }
                    </th>
                  `,
                )}
              </tr>
            `,
          )}
        </thead>
        <tbody>
          ${table.getRowModel().rows.map((row) => {
            const rowTitle = this.calculateRowTitle(row.original);
            return html`
              <tr title="${rowTitle}" aria-label="${rowTitle}">
                ${row
                  .getAllCells()
                  .map(
                    (cell) => html`
                      <td part="cell">
                        ${flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    `,
                  )}
              </tr>
            `;
          })}
        </tbody>
      </table>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    [elementName]: DataTableElement<Record<string, unknown>>;
  }
}
