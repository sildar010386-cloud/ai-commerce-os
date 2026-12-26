// Three small fixes to the installed Baileys 6.7.24, applied before it is loaded (index.js). Field report 2026-12-26, phone 2:
// «unexpected error in 'processing offline nodes' | error: bad-request», after which no client message reached the CRM.
//  1. Everything WhatsApp kept while we were offline is handled by one loop. An exception in one item ended the loop and left its
//     «isProcessing» flag set, so nothing that came later was handled or acknowledged, on every connect again, while the
//     connection looked fine. Now the failed item is logged and the loop goes on.
//  2. For a message WhatsApp marks «unavailable» Baileys asks the phone to resend it, outside any try. A refused request threw the
//     whole message away. Now the refusal is logged and the message continues to the ordinary «could not decrypt» placeholder.
//  3. WhatsApp hands the kept items over in batches of 100, one per «offline_batch» request, and holds the rest - live messages
//     included - until asked again. Baileys 6.7.24 asked once: with more than 100 kept items nothing newer ever came, on every
//     connect. Now the next batch is asked for as soon as the previous one has arrived, until WhatsApp says it was the last
//     (the way Baileys 7.3.1 does it: lib/Socket/socket.js, requestOfflineBatch).
// Idempotent; a text that is not found (another Baileys version) changes nothing and is reported.
import fs from 'node:fs';
import path from 'node:path';

export const PATCHES = [
  {
    file: 'messages-recv.js', name: 'offline loop',
    from: '                    await nodeProcessor(node);\n',
    to: '                    try { await nodeProcessor(node); } /* bikas */\n' +
      "                    catch (error) { logger.error({ err: error, node }, 'offline item failed, going on with the next one'); }\n"
  },
  {
    file: 'messages-recv.js', name: 'placeholder resend',
    from: '        }, 15000);\n        return sendPeerDataOperationMessage(pdoMessage);\n',
    to: '        }, 15000);\n        try { return await sendPeerDataOperationMessage(pdoMessage); } /* bikas */\n' +
      "        catch (error) { logger.error({ err: error }, 'the phone could not be asked to resend a message'); return undefined; }\n"
  },
  {
    file: 'socket.js', name: 'offline batches',
    from: `    ws.on('CB:ib,,offline_preview', (node) => {
        logger.info('offline preview received', JSON.stringify(node));
        sendNode({
            tag: 'ib',
            attrs: {},
            content: [{ tag: 'offline_batch', attrs: { count: '100' } }]
        });
    });
`,
    to: `    /* bikas: ask for every batch, not only the first */
    let catchUp = false, sinceRequest = 0, batchTimer;
    const askLater = () => { clearTimeout(batchTimer); batchTimer = setTimeout(() => { if (catchUp && !closed && sinceRequest) askBatch(); }, 100); };
    const askBatch = async () => {
        const got = sinceRequest;
        sinceRequest = 0;
        try {
            await sendNode({ tag: 'ib', attrs: {}, content: [{ tag: 'offline_batch', attrs: { count: '100' } }] });
            if (got) logger.info('offline batch: ' + got + ' received, next one requested');
        }
        catch (error) {
            logger.warn({ error }, 'failed to request offline batch');
            if (catchUp && !closed && ws.isOpen) { sinceRequest = got || 1; askLater(); }
        }
    };
    ws.on('frame', (frame) => {
        if (!catchUp || !frame || !frame.attrs || frame.attrs.offline === undefined) return;
        sinceRequest += 1;
        askLater();
    });
    ws.on('CB:ib,,offline', () => { catchUp = false; clearTimeout(batchTimer); });
    ws.on('CB:ib,,offline_preview', (node) => {
        const kept = getBinaryNodeChild(node, 'offline_preview');
        logger.info('offline preview: ' + ((kept && kept.attrs && kept.attrs.count) || '?') + ' items kept by WhatsApp');
        catchUp = true;
        sinceRequest = 0;
        askBatch();
    });
`
  }
];

export function patchBaileys(pkgDir, log = {}) {
  const missing = [];
  for (const name of new Set(PATCHES.map((p) => p.file))) {
    const file = path.join(pkgDir, 'lib', 'Socket', name);
    try {
      const before = fs.readFileSync(file, 'utf8');
      let text = before;
      for (const p of PATCHES.filter((x) => x.file === name)) {
        if (text.includes(p.to)) continue;
        if (text.split(p.from).length !== 2) { missing.push(p.name); continue; }
        text = text.replace(p.from, () => p.to);
      }
      if (text !== before) {
        const tmp = file + '.' + process.pid + '.tmp';
        fs.writeFileSync(tmp, text);
        fs.renameSync(tmp, file);
      }
    } catch (e) { missing.push(name + ' ' + String((e && e.code) || (e && e.message))); }
  }
  if (missing.length && log.warn) log.warn('baileys fixes not applied: ' + missing.join(', '));
  return missing.length === 0;
}
