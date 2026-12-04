import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, toFunctionSelector } from 'viem';
import { dnsEncode, encodeSetTexts, normalizeName, permissionedResolverAbi } from '../src/index.ts';

test('dnsEncode produces length-prefixed labels after ENSIP-15 normalization', () => {
  // 05 'shark' 0a 'sharkbluff' 03 'eth' 00
  const expected = '0x05736861726b0a736861726b626c7566660365746800';
  assert.equal(dnsEncode('shark.sharkbluff.eth'), expected);
  assert.equal(dnsEncode('Shark.SharkBluff.eth'), expected);
});

test('normalizeName rejects names that fail ENS normalization', () => {
  assert.equal(normalizeName('Alice.eth'), 'alice.eth');
  assert.throws(() => normalizeName('bad name.eth'));
});

test('encodeSetTexts emits one setText(bytes,string,string) call per record', () => {
  const calls = encodeSetTexts('shark.sharkbluff.eth', { description: 'test', 'com.sharkbluff.role': 'agent' });
  assert.equal(calls.length, 2);
  const selector = toFunctionSelector('setText(bytes,string,string)');
  for (const call of calls) assert.ok(call.startsWith(selector));
  const decoded = decodeFunctionData({ abi: permissionedResolverAbi, data: calls[1]! });
  assert.equal(decoded.functionName, 'setText');
  assert.deepEqual(decoded.args, [dnsEncode('shark.sharkbluff.eth'), 'com.sharkbluff.role', 'agent']);
});
