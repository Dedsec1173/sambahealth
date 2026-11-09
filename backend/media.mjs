'use strict';

import { createReadStream, existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

/**
 * Avatar upload, media erasure and the /media route (P1-14).
 * S3 is optional; the local media directory remains the zero-config fallback.
 */
export function createMedia({
  persist,
  S3_MEDIA,
  MEDIA_ROOT,
  AVATAR_MAX_BYTES,
  MIME,
  securityHeaders,
  corsHeaders,
  PRODUCTION,
  ALLOWED_ORIGINS,
  ensureMediaErasures,
  retryMediaErasures,
}) {
  async function saveAvatarFile(kind, id, dataUrl) {
    const raw = String(dataUrl || '').trim();
    const match = raw.match(/^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      return { ok: false, error: 'Use a PNG, JPEG or WebP photo.' };
    }
    const subtype = match[2].toLowerCase() === 'jpg' ? 'jpeg' : match[2].toLowerCase();
    let buffer;
    try {
      buffer = Buffer.from(match[3].replace(/\s+/g, ''), 'base64');
    } catch {
      return { ok: false, error: 'That photo could not be decoded.' };
    }
    if (!buffer.length) {
      return { ok: false, error: 'That photo file looks empty.' };
    }
    if (buffer.length > AVATAR_MAX_BYTES) {
      return { ok: false, error: 'Choose a photo under 900 KB.' };
    }
    const safeKind =
      String(kind || 'user')
        .replace(/[^a-z0-9_-]/gi, '')
        .toLowerCase() || 'user';
    const safeId =
      String(id || 'user')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64) || 'user';
    const filename = `${safeId}.${subtype === 'jpeg' ? 'jpg' : subtype}`;
    const key = `avatars/${safeKind}/${filename}`;
    if (S3_MEDIA.configured) {
      try {
        const uploaded = await S3_MEDIA.putObject({
          key,
          body: buffer,
          contentType: `image/${subtype}`,
        });
        if (!uploaded.ok) return { ok: false, error: 'Photo storage is unavailable. Try again.' };
        return {
          ok: true,
          key,
          photoUrl: S3_MEDIA.publicUrl(key) || `/media/${key}?v=${Date.now()}`,
        };
      } catch {
        return { ok: false, error: 'Photo storage is unavailable. Try again.' };
      }
    }
    const dir = join(MEDIA_ROOT, 'avatars', safeKind);
    mkdirSync(dir, { recursive: true });
    const abs = join(dir, filename);
    writeFileSync(abs, buffer);
    return {
      ok: true,
      key,
      photoUrl: `/media/${key}?v=${Date.now()}`,
    };
  }

  /** Avatar object key for a wallet, including records saved before photoKey. */
  function mediaKeyFromWallet(wallet) {
    const stored = String(wallet?.patient?.photoKey || '')
      .trim()
      .replace(/^\/+/, '');
    if (stored && !stored.includes('..')) return stored;
    const url = String(wallet?.patient?.photoUrl || '');
    const match = url.match(/^(?:https?:\/\/[^/]+)?\/media\/([^?#]+)/);
    if (!match) return '';
    try {
      const key = decodeURIComponent(match[1]);
      return key.includes('..') ? '' : key;
    } catch {
      return '';
    }
  }

  /**
   * Remove the patient's avatar before the wallet row disappears (L-26).
   * Best effort: a provider error is reported, not raised, so account deletion
   * still completes. The local file is removed even when S3 is configured so a
   * storage migration cannot leave a copy behind.
   */
  async function eraseMediaKey(key) {
    if (!key) return { key: '', erased: false, error: '' };
    const errors = [];
    if (S3_MEDIA.configured) {
      try {
        const result = await S3_MEDIA.deleteObject(key);
        if (!result.ok) errors.push(result.error || 'S3 delete failed.');
      } catch (error) {
        errors.push(error?.message || 'S3 delete failed.');
      }
    }
    const abs = normalize(join(MEDIA_ROOT, key));
    const root = normalize(MEDIA_ROOT);
    if (abs.startsWith(root + '/') || abs.startsWith(root + '\\')) {
      try {
        if (existsSync(abs)) unlinkSync(abs);
      } catch (error) {
        errors.push(error?.message || 'Local media delete failed.');
      }
    }
    if (errors.length) {
      process.stderr.write(`[media] avatar erase failed for ${key}: ${errors.join(' ')}\n`);
    }
    return { key, erased: errors.length === 0, error: errors.join(' ') };
  }

  async function erasePatientMedia(wallet) {
    return eraseMediaKey(mediaKeyFromWallet(wallet));
  }

  async function runMediaErasureSweep(now = Date.now()) {
    return retryMediaErasures({
      records: ensureMediaErasures(),
      now,
      erase: async (record) => {
        const result = await eraseMediaKey(record.key);
        return { ok: result.erased, error: result.error };
      },
      persist,
      log: (line) => process.stderr.write(`${line}\n`),
    });
  }

  async function serveMedia(req, res, urlPath) {
    const relative = decodeURIComponent(String(urlPath || '').replace(/^\/media\/?/, ''));
    if (!relative || relative.includes('\0') || relative.includes('..')) return false;
    const abs = normalize(join(MEDIA_ROOT, relative));
    const root = normalize(MEDIA_ROOT);
    if (abs === root || abs.startsWith(root + '/') || abs.startsWith(root + '\\')) {
      if (existsSync(abs) && statSync(abs).isFile()) {
        const type = MIME[extname(abs).toLowerCase()] || 'application/octet-stream';
        const stats = statSync(abs);
        res.writeHead(200, {
          'Content-Type': type,
          'Content-Length': stats.size,
          'Cache-Control': 'private, max-age=86400',
          ...securityHeaders({ production: PRODUCTION }),
          ...corsHeaders(req, ALLOWED_ORIGINS),
        });
        createReadStream(abs).pipe(res);
        return true;
      }
    }
    if (S3_MEDIA.configured) {
      try {
        const object = await S3_MEDIA.getObject(relative);
        if (object.ok) {
          const body = Buffer.from(await object.response.arrayBuffer());
          const type =
            object.response.headers.get('content-type') || 'application/octet-stream';
          res.writeHead(200, {
            'Content-Type': type,
            'Content-Length': body.length,
            'Cache-Control': 'private, max-age=86400',
            ...securityHeaders({ production: PRODUCTION }),
            ...corsHeaders(req, ALLOWED_ORIGINS),
          });
          res.end(body);
          return true;
        }
      } catch {
        // Fall through to the caller's 404; never leak provider details.
      }
    }
    return false;
  }

  return {
    eraseMediaKey,
    erasePatientMedia,
    mediaKeyFromWallet,
    runMediaErasureSweep,
    saveAvatarFile,
    serveMedia,
  };
}
