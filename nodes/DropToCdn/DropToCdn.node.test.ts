import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IExecuteFunctions, INode, JsonObject } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { DropToCdn } from './DropToCdn.node';

const node: INode = {
	id: 'test',
	name: 'Drop to CDN',
	type: 'n8n-nodes-droptocdn.dropToCdn',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

const LIMIT_MESSAGE =
	'Monthly upload limit reached (150). Your Free plan allows 150 uploads a month; the count resets on 2026-12-16 (UTC). Starter allows 1,000 a month: https://droptocdn.com/pricing?ref=api_quota';
const LIMIT_HINT = 'Your Free plan allows 150 uploads a month.';

class AxiosError extends Error {
	response: { status: number; data: unknown };
	constructor(status: number, data: unknown) {
		super(`Request failed with status code ${status}`);
		this.name = 'AxiosError';
		this.response = { status, data };
	}
}

// The node runs the "get" operation, whose request the stubbed helper refuses
// the way n8n-core does: by throwing a NodeApiError built from the axios error.
function context(continueOnFail: boolean): IExecuteFunctions {
	const refusal = new AxiosError(403, {
		error: LIMIT_MESSAGE,
		code: 'upload_limit_reached',
		message: LIMIT_MESSAGE,
		status: 403,
		hint: LIMIT_HINT,
		docs: 'https://droptocdn.com/docs/api',
	});
	const params: Record<string, string> = { resource: 'file', operation: 'get', fileId: 'abc' };
	return {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name: string) => params[name],
		getNode: () => node,
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: async () => {
				throw new NodeApiError(node, refusal as unknown as JsonObject);
			},
		},
	} as unknown as IExecuteFunctions;
}

describe('DropToCdn.execute on a plan limit refusal', () => {
	it('throws an error whose headline is the API message and description is the hint', async () => {
		await assert.rejects(new DropToCdn().execute.call(context(false)), (err: NodeApiError) => {
			assert.equal(err.message, LIMIT_MESSAGE);
			assert.equal(err.description, LIMIT_HINT);
			return true;
		});
	});

	it('puts the API message, not the generic 403 text, in the item when continuing on fail', async () => {
		const [items] = await new DropToCdn().execute.call(context(true));
		assert.deepEqual(items[0].json, { error: LIMIT_MESSAGE });
	});
});
