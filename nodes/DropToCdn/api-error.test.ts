import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { INode, JsonObject } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { toNodeApiError } from './api-error';

const node: INode = {
	id: 'test',
	name: 'Drop to CDN',
	type: 'n8n-nodes-droptocdn.dropToCdn',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

// What n8n's HTTP helper catches: an AxiosError carrying the parsed response body.
class AxiosError extends Error {
	response: { status: number; data: unknown };
	constructor(status: number, data: unknown) {
		super(`Request failed with status code ${status}`);
		this.name = 'AxiosError';
		this.response = { status, data };
	}
}

// What the node's catch block actually receives. n8n-core's
// httpRequestWithAuthentication ends with `throw new NodeApiError(this.getNode(), error)`,
// so the node sees a NodeApiError, not the AxiosError.
const fromHelper = (status: number, data: unknown): unknown =>
	new NodeApiError(node, new AxiosError(status, data) as unknown as JsonObject);

const raw = (status: number, data: unknown): unknown => new AxiosError(status, data);

const shapes: Array<[string, (status: number, data: unknown) => unknown]> = [
	['as thrown by the HTTP helper', fromHelper],
	['as a raw axios error', raw],
];

const envelope = (status: number, code: string, error: string, hint: string) => ({
	error,
	code,
	message: error,
	status,
	hint,
	docs: 'https://droptocdn.com/docs/api',
});

for (const [shape, make] of shapes) {
	describe(`toNodeApiError for plan limit refusals, ${shape}`, () => {
		it('shows the monthly limit text as the headline, not the generic 403 text', () => {
			const err = toNodeApiError(
				node,
				make(
					403,
					envelope(
						403,
						'upload_limit_reached',
						'Monthly upload limit reached (150). Your Free plan allows 150 uploads a month; the count resets on 2026-12-16 (UTC). Starter allows 1,000 a month: https://droptocdn.com/pricing?ref=api_quota',
						'Your Free plan allows 150 uploads a month; the count resets on 2026-12-16 (UTC). Starter allows 1,000 a month: https://droptocdn.com/pricing',
					),
				),
				0,
			);
			assert.match(err.message, /^Monthly upload limit reached \(150\)/);
			assert.doesNotMatch(err.message, /check your credentials/);
			assert.equal(err.httpCode, '403');
		});

		it('puts the hint in the description', () => {
			const hint = 'Your Free plan includes 500 MB of storage. Delete files you no longer need.';
			const err = toNodeApiError(
				node,
				make(403, envelope(403, 'storage_quota_exceeded', 'Storage quota exceeded', hint)),
				0,
			);
			assert.equal(err.message, 'Storage quota exceeded');
			assert.equal(err.description, hint);
		});

		it('does the same for a file that is too large (413)', () => {
			const err = toNodeApiError(
				node,
				make(
					413,
					envelope(
						413,
						'file_too_large',
						'File exceeds max size of 16 MB for your plan',
						'Your Free plan allows files up to 16 MB. Upload a smaller file.',
					),
				),
				0,
			);
			assert.equal(err.message, 'File exceeds max size of 16 MB for your plan');
			assert.equal(err.httpCode, '413');
		});
	});

	describe(`toNodeApiError for everything else, ${shape}`, () => {
		it('keeps the standard message for a real credentials failure', () => {
			const err = toNodeApiError(
				node,
				make(401, envelope(401, 'unauthorized', 'Invalid API key', 'Check your key.')),
				0,
			);
			assert.equal(err.message, 'Authorization failed - please check your credentials');
		});

		it('keeps the standard message for a 403 that is not a plan limit', () => {
			const err = toNodeApiError(
				node,
				make(403, envelope(403, 'forbidden', 'Forbidden', 'Not your file.')),
				0,
			);
			assert.equal(err.message, 'Forbidden - perhaps check your credentials?');
		});

		it('ignores a body that is not an object', () => {
			const err = toNodeApiError(node, make(403, '<html>blocked</html>'), 0);
			assert.equal(err.message, 'Forbidden - perhaps check your credentials?');
		});
	});
}

describe('toNodeApiError without a response', () => {
	it('does not throw and matches n8n for an error with no response body', () => {
		const failure = new Error('getaddrinfo ENOTFOUND api.droptocdn.com');
		const err = toNodeApiError(node, failure, 0);
		const standard = new NodeApiError(node, failure as unknown as JsonObject, { itemIndex: 0 });
		assert.equal(err.message, standard.message);
		assert.equal(err.description, standard.description);
	});
});
