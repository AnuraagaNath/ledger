import { err, ok } from '@core/types';
import type { PaymentMethod, Result, TransactionDraft } from '@core/types';

export interface PythonApiConfig {
  readonly baseUrl: string;
  readonly getAccessToken: () => Promise<string | null>;
  readonly timeoutMs?: number;
}

export interface ApiStatementParseResponse {
  readonly drafts: readonly TransactionDraft[];
  readonly expense_count: number;
  readonly income_count: number;
  readonly savings_count: number;
  readonly transfer_count: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

/** Thin typed HTTP adapter for the Python FastAPI backend (`ledger_services.api`). */
export class PythonApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: PythonApiConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  private async postJson<T>(path: string, body: Record<string, unknown>): Promise<Result<T>> {
    const token = await this.config.getAccessToken();
    if (!token) {
      return err({ code: 'SYNC_ERROR', message: 'Sign in required to call backend API.' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        return err({
          code: 'SYNC_ERROR',
          message: `API request failed (${response.status}).`,
        });
      }
      const data = (await response.json()) as T;
      return ok(data);
    } catch (cause) {
      const message =
        cause instanceof Error && cause.name === 'AbortError'
          ? 'Backend request timed out.'
          : 'Unable to reach backend API.';
      return err({ code: 'SYNC_ERROR', message, cause });
    } finally {
      clearTimeout(timer);
    }
  }

  async parseNaturalLanguage(
    text: string,
    defaultMethod: PaymentMethod = 'UPI',
  ): Promise<Result<readonly TransactionDraft[]>> {
    const res = await this.postJson<{ drafts: TransactionDraft[] }>('/v1/parse/nlp', {
      text,
      default_method: defaultMethod,
    });
    if (!res.ok) return res;
    return ok(res.value.drafts);
  }

  async parseStatementCsv(csvText: string): Promise<Result<ApiStatementParseResponse>> {
    return this.postJson<ApiStatementParseResponse>('/v1/parse/statement-csv', {
      csv_text: csvText,
    });
  }
}
