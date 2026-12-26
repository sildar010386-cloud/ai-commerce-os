// Two small fixes to the installed Baileys 6.7.24, applied before it is loaded (index.js). Field report 2026-12-26, phone 2:
// «unexpected error in 'processing offline nodes' | error: bad-request», after which no client message reached the CRM.
//  1. Everything WhatsApp kept while we were offline is handled by one loop. An exception in one item ended the loop and left its
//     «isProcessing» flag set, so nothing that came later was handled or acknowledged, on every connect again, while the
//     connection looked fine. Now the failed item is logged and the loop goes on.
//  2. For a message WhatsApp marks «unavailable» Baileys asks the phone to resend it, outside any try. A refused request threw the
//     whole message away. Now the refusal is logged and the message continues to the ordinary «could not decrypt» placeholder.
// Idempotent; a text that is not found (another Baileys version) changes nothing and is reported.
import fs from 'node:fs';
import path from 'node:path';

export const PATCHES = [
  {
    name: 'offline loop',
    from: '                    await nodeProcessor(node);\n',
    to: '                    try { await nodeProcessor(node); } /* bikas */\n' +
      "                    catch (error) { logger.error({ err: error, node }, 'offline item failed, going on with the next one'); }\n"
  },
  {
    name: 'placeholder resend',
    from: '        }, 15000);\n        return sendPeerDataOperationMessage(pdoMessage);\n',
    to: '        }, 15000);\n        try { return await sendPeerDataOperationMessage(pdoMessage); } /* bikas */\n' +
      "        catch (error) { logger.error({ err: error }, 'the phone could not be asked to resend a message'); return undefined; }\n"
  }
];

export function patchBaileys(pkgDir, log = {}) {
  const file = path.join(pkgDir, 'lib', 'Socket', 'messages-recv.js');
  const missing = [];
  try {
    const before = fs.readFileSync(file, 'utf8');
    let text = before;
    for (const p of PATCHES) {
      if (text.includes(p.to)) continue;
      if (text.split(p.from).length !== 2) { missing.push(p.name); continue; }
      text = text.replace(p.from, () => p.to);
    }
    if (text !== before) {
      const tmp = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, file);
    }
  } catch (e) { missing.push(String((e && e.code) || (e && e.message))); }
  if (missing.length && log.warn) log.warn('baileys fixes not applied: ' + missing.join(', '));
  return missing.length === 0;
}
