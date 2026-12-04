import type { INode, JsonObject } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

// Refusals that mean "you hit your plan", as sent in the API's `code` field.
const PLAN_LIMIT_CODES = ['upload_limit_reached', 'storage_quota_exceeded', 'file_too_large'];

type PlanLimitBody = { message: string; hint?: string };

/**
 * The API's JSON error body. On a raw axios error it is `response.data`; n8n's
 * HTTP helper has already wrapped it in a NodeApiError by the time the node's
 * catch block runs, and that keeps the body in `context.data`.
 */
function responseBody(error: unknown): unknown {
	const e = error as { response?: { data?: unknown }; context?: { data?: unknown } } | null;
	return e?.response?.data ?? e?.context?.data;
}

function planLimitBody(error: unknown): PlanLimitBody | null {
	const data = responseBody(error);
	if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

	const { code, message, hint } = data as Record<string, unknown>;
	if (typeof code !== 'string' || !PLAN_LIMIT_CODES.includes(code)) return null;
	if (typeof message !== 'string' || !message) return null;

	return { message, hint: typeof hint === 'string' && hint ? hint : undefined };
}

/**
 * n8n replaces the message of a 403 with "Forbidden - perhaps check your
 * credentials?", which sends someone at their plan limit to debug a key that
 * works. For plan limit refusals the API's own message becomes the headline and
 * its hint the description; every other error keeps n8n's standard handling.
 *
 * `this.helpers.httpRequestWithAuthentication` throws a NodeApiError already,
 * and n8n's constructor returns an existing NodeApiError unchanged, ignoring
 * its options, so that instance is edited in place. The description is also set
 * after construction because the constructor replaces a `description` option
 * with the response body's `message`.
 */
export function toNodeApiError(node: INode, error: unknown, itemIndex: number): NodeApiError {
	const limit = planLimitBody(error);
	if (!limit) return new NodeApiError(node, error as JsonObject, { itemIndex });

	const apiError =
		error instanceof NodeApiError
			? error
			: new NodeApiError(node, error as JsonObject, { itemIndex });
	apiError.message = limit.message;
	apiError.description = limit.hint;
	apiError.context.itemIndex = itemIndex;
	return apiError;
}
