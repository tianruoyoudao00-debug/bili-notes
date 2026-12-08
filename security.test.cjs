const {test}=require('node:test'),assert=require('node:assert/strict');const {redactSecrets}=require('./security.cjs');
test('接口错误与运行日志不回显输入的密钥',()=>{const secret='sk-'+'aB7'.repeat(16);const result=redactSecrets('Authentication failed: '+secret+'; Bearer '+secret,[secret]);assert.ok(!result.includes(secret));assert.ok(result.includes('[REDACTED]'));});
test('非标准格式的用户密钥也会按已知值遮挡',()=>{const secret='custom-'+'x'.repeat(25);assert.equal(redactSecrets('key='+secret,[secret]),'key=[REDACTED]');});
