import { css, html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { StatementPeriodEntry } from "@app/bank-statement/types";
import { isYearMonthCode, type YearMonthCode } from "@app/bank-statement/year-month-code";
import { prefixedElementName } from "@/prefixed-element-name.ts";
import {
  formatMonthLabel,
  groupStatementsByYear,
  resolveYearSelection,
  type YearGroup,
} from "@/navigation.ts";
import { withWAStyles } from "@/wa-styles.ts";
import "@wa/components/avatar/avatar.js";
import "@wa/components/breadcrumb/breadcrumb.js";
import "@wa/components/breadcrumb-item/breadcrumb-item.js";
import "@wa/components/dropdown/dropdown.js";
import "@wa/components/dropdown-item/dropdown-item.js";
import "@wa/components/button/button.js";

const elementName = prefixedElementName<"navbar">("navbar");

interface WaSelectEventDetail {
  item?: {
    value?: string;
  };
}

interface WaDropdownLike extends Element {
  open: boolean;
}

@customElement(elementName)
export class NavbarElement extends LitElement {
  static override styles = withWAStyles(css`
    :host {
      display: block;
      position: sticky;
      top: 0;
      z-index: 20;
      background-color: var(--wa-color-surface-default);
      border-bottom: var(--wa-border-width-s) solid var(--wa-color-border-quiet);
    }

    .navbar-inner {
      max-width: var(--my-container-size-xl);
      margin: 0 auto;
      padding: var(--wa-space-xs) var(--wa-space-m);
      box-sizing: border-box;
      justify-content: space-between;
    }

    .brand {
      text-decoration: none;
      color: var(--wa-color-text-normal);
    }

    wa-avatar {
      --size: var(--wa-space-2xl);
    }

    .brand-title {
      font-size: var(--wa-font-size-s);
      font-weight: var(--wa-font-weight-bold);
      white-space: nowrap;
    }

    wa-breadcrumb {
      min-width: 0;
    }

    wa-breadcrumb-item::part(label) {
      font-size: var(--wa-font-size-s);
      font-weight: var(--wa-font-weight-semibold);
      white-space: nowrap;
    }

    .month-code {
      font-size: var(--wa-font-size-2xs);
      color: var(--wa-color-text-quiet);
    }

    .status-label {
      font-size: var(--wa-font-size-s);
      color: var(--wa-color-text-quiet);
    }

    @media (max-width: 480px) {
      .brand-title {
        display: none;
      }
    }

    @media print {
      :host {
        display: none !important;
      }
    }
  `);

  @property({ attribute: false })
  statements: StatementPeriodEntry[] = [];

  @property({ type: String })
  activeYearMonth: YearMonthCode | null = null;

  @property({ type: Boolean })
  loading = false;

  @property({ type: String })
  error: string | null = null;

  private readonly handleBeforePrint = () => {
    const dropdowns = this.renderRoot.querySelectorAll<WaDropdownLike>("wa-dropdown");
    for (const dropdown of dropdowns) {
      dropdown.open = false;
    }
  };

  override connectedCallback() {
    super.connectedCallback();
    globalThis.addEventListener("beforeprint", this.handleBeforePrint);
  }

  override disconnectedCallback() {
    globalThis.removeEventListener("beforeprint", this.handleBeforePrint);
    super.disconnectedCallback();
  }

  private emitStatementSelect(yearMonth: YearMonthCode) {
    this.dispatchEvent(
      new CustomEvent<{ yearMonth: YearMonthCode }>("statement-select", {
        detail: { yearMonth },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleSelectLatest = (event?: Event) => {
    event?.preventDefault();
    const groups = groupStatementsByYear(this.statements);
    const latest = groups[0]?.months[0];
    if (latest) {
      this.emitStatementSelect(latest.yearMonth);
    }
  };

  private handleYearSelect = (event: CustomEvent<WaSelectEventDetail>) => {
    const rawValue = event.detail?.item?.value;
    if (!rawValue) return;
    const selectedYear = Number.parseInt(rawValue, 10);
    if (!Number.isFinite(selectedYear)) return;
    const groups = groupStatementsByYear(this.statements);
    const targetYearMonth = resolveYearSelection(groups, selectedYear);
    if (targetYearMonth) {
      this.emitStatementSelect(targetYearMonth);
    }
  };

  private handleMonthSelect = (event: CustomEvent<WaSelectEventDetail>) => {
    const rawValue = event.detail?.item?.value;
    if (!rawValue || !isYearMonthCode(rawValue)) return;
    this.emitStatementSelect(rawValue);
  };

  private resolveActivePeriod(groups: readonly YearGroup[]) {
    const hasValidActive = this.activeYearMonth !== null && isYearMonthCode(this.activeYearMonth);
    const parsedYear = hasValidActive
      ? Number.parseInt(this.activeYearMonth!.split("-")[0], 10)
      : null;
    const parsedMonth = hasValidActive
      ? Number.parseInt(this.activeYearMonth!.split("-")[1], 10)
      : null;
    const activeGroup =
      (parsedYear !== null ? groups.find((group) => group.year === parsedYear) : undefined) ??
      groups[0];
    const yearLabel = parsedYear !== null ? String(parsedYear) : String(activeGroup.year);
    const monthLabel = parsedMonth !== null ? formatMonthLabel(parsedMonth) : "Select month";

    return {
      activeYear: parsedYear ?? activeGroup.year,
      activeGroup,
      yearLabel,
      monthLabel,
    };
  }

  override render() {
    const groups = groupStatementsByYear(this.statements);

    return html`
      <header class="navbar-inner wa-cluster wa-gap-s">
        <a
          class="brand wa-cluster wa-gap-xs"
          href="/"
          @click=${this.handleSelectLatest}
          aria-label="Financial Coach"
        >
          <wa-avatar image="/icons.png" label="Financial Coach"></wa-avatar>
          <span class="brand-title">Financial Coach</span>
        </a>

        <wa-breadcrumb label="Statement navigation">
          <wa-breadcrumb-item @click=${this.handleSelectLatest}>Statements</wa-breadcrumb-item>
          ${this.renderSelectors(groups)}
        </wa-breadcrumb>
      </header>
    `;
  }

  private renderSelectors(groups: readonly YearGroup[]) {
    if (groups.length === 0) {
      if (this.loading) {
        return html`<wa-breadcrumb-item
          ><span class="status-label">Loading…</span></wa-breadcrumb-item
        >`;
      }
      if (this.error) {
        return html`<wa-breadcrumb-item
          ><span class="status-label">Unavailable</span></wa-breadcrumb-item
        >`;
      }
      return nothing;
    }

    const { activeYear, activeGroup, yearLabel, monthLabel } = this.resolveActivePeriod(groups);

    return html`
      <wa-breadcrumb-item>
        <wa-dropdown placement="bottom-start" @wa-select=${this.handleYearSelect}>
          <wa-button slot="trigger" size="s" appearance="outlined" variant="neutral" with-caret>
            ${yearLabel}
          </wa-button>
          ${repeat(
            groups,
            (group) => group.year,
            (group) => html`
              <wa-dropdown-item
                type="checkbox"
                value="${String(group.year)}"
                .checked=${group.year === activeYear}
              >
                ${group.year}
                <span slot="details" class="month-code">${group.months.length} mo</span>
              </wa-dropdown-item>
            `,
          )}
        </wa-dropdown>
      </wa-breadcrumb-item>

      <wa-breadcrumb-item>
        <wa-dropdown placement="bottom-end" @wa-select=${this.handleMonthSelect}>
          <wa-button slot="trigger" size="s" appearance="accent" variant="brand" with-caret>
            ${monthLabel}
          </wa-button>
          ${repeat(
            activeGroup.months,
            (monthOption) => monthOption.yearMonth,
            (monthOption) => html`
              <wa-dropdown-item
                type="checkbox"
                value="${monthOption.yearMonth}"
                .checked=${monthOption.yearMonth === this.activeYearMonth}
              >
                ${monthOption.label}
                <span slot="details" class="month-code">${monthOption.yearMonth}</span>
              </wa-dropdown-item>
            `,
          )}
        </wa-dropdown>
      </wa-breadcrumb-item>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    [elementName]: NavbarElement;
  }
}
