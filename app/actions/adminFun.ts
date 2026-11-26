'use server';

import { refresh } from 'next/cache';
import { z } from 'zod';

import { parse, run, type ActionState } from '@/lib/action';
import { requireRole } from '@/lib/auth';
import { FX, IMAGE_STYLES, MOODS, type FxAssetPayload, type Mood, type MoodName } from '@/lib/fx';
import { sniffAudio, sniffImage } from '@/lib/media';
import { broadcast, db, emitToUser, hub, UserError } from '@/lib/hub';
import { audit } from '@/lib/audit';

const FX_MAX_BYTES = 2_000_000;

/** Harmless screen effects for fun – everyone (`userId` null) or one player. */
export async function trollAction(effect: string, userId: string | null) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    if (!Object.hasOwn(FX, effect)) throw new UserError('Unbekannter Effekt.');
    const payload: { effect: string; by: string; sound?: string } = { effect, by: actor.username };
    if (effect === 'disco') {
      const id = (await db.systemSettings.findUnique({ where: { id: 1 }, select: { discoSoundId: true } }))?.discoSoundId;
      if (id && (await db.fxAsset.count({ where: { id, kind: 'sound' } }))) payload.sound = `/fx/${id}`;
    }
    if (userId) {
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, username: true } });
      if (!user) throw new UserError('Spieler nicht gefunden.');
      emitToUser(user.id, 'fx', payload);
      await audit(actor, 'Effekt', user, effect);
      return `Effekt an ${user.username} geschickt.`;
    }
    broadcast('fx', payload);
    await audit(actor, 'Effekt', null, `${effect}, an alle`);
    return 'Effekt an alle geschickt.';
  });
}


/** Adds a sound or image to the fun library; the type comes from the file's bytes. */
export async function uploadFxAsset(_: ActionState, form: FormData) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    const file = form.get('file');
    const name = String(form.get('name') ?? '').trim().slice(0, 40);
    if (!(file instanceof File) || file.size === 0) throw new UserError('Keine Datei.');
    if (file.size > FX_MAX_BYTES) throw new UserError('Datei ist zu groß (max. 2 MB).');
    const data = new Uint8Array(await file.arrayBuffer());
    const image = sniffImage(data);
    const audio = image ? null : sniffAudio(data);
    if (!image && !audio) throw new UserError('Nur Bilder (JPG, PNG, WebP, GIF) oder Sounds (MP3, OGG, WAV, M4A).');
    const label = name || file.name.replace(/\.[^.]+$/, '').slice(0, 40);
    await db.fxAsset.create({ data: { kind: image ? 'image' : 'sound', name: label, mime: (image ?? audio)!, data } });
    await audit(actor, 'Fun-Datei hinzugefügt', null, `${image ? 'Bild' : 'Sound'} „${label}“`);
    refresh();
    return image ? 'Bild hinzugefügt.' : 'Sound hinzugefügt.';
  });
}

export async function deleteFxAsset(id: string) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    const gone = await db.fxAsset.findUnique({ where: { id }, select: { name: true, kind: true } });
    await db.fxAsset.deleteMany({ where: { id } });
    if (gone) await audit(actor, 'Fun-Datei gelöscht', null, `${gone.kind === 'image' ? 'Bild' : 'Sound'} „${gone.name}“`);
    refresh();
    return 'Gelöscht.';
  });
}

/** Plays an uploaded sound or shows an uploaded image – for everyone (`userId` null) or one player. */
/** Plays an uploaded sound, an uploaded image, or both together, for everyone or one player. */
export async function playFx(soundId: string | null, imageId: string | null, style: string, userId: string | null) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    if (!soundId && !imageId) throw new UserError('Wähle einen Sound oder ein Bild.');
    if (imageId && !Object.hasOwn(IMAGE_STYLES, style)) throw new UserError('Unbekannter Effekt.');
    const ids = [soundId, imageId].filter((x): x is string => !!x);
    const assets = await db.fxAsset.findMany({ where: { id: { in: ids } }, select: { id: true, kind: true, name: true } });
    const sound = soundId ? assets.find((a) => a.id === soundId && a.kind === 'sound') : undefined;
    const image = imageId ? assets.find((a) => a.id === imageId && a.kind === 'image') : undefined;
    if ((soundId && !sound) || (imageId && !image)) throw new UserError('Nicht gefunden.');
    const payload: FxAssetPayload = {
      effect: 'asset',
      by: actor.username,
      ...(sound ? { sound: `/fx/${sound.id}` } : {}),
      ...(image ? { image: `/fx/${image.id}`, style: style as keyof typeof IMAGE_STYLES } : {}),
    };
    const what = [sound, image].filter(Boolean).map((a) => `„${a!.name}“`).join(' + ');
    if (userId) {
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, username: true } });
      if (!user) throw new UserError('Spieler nicht gefunden.');
      emitToUser(user.id, 'fx', payload);
      await audit(actor, 'Fun-Datei abgespielt', user, what);
      return `${what} an ${user.username}.`;
    }
    broadcast('fx', payload);
    await audit(actor, 'Fun-Datei abgespielt', null, `${what}, an alle`);
    return `${what} an alle.`;
  });
}

/** Starts an atmosphere preset for everyone (kept for players who join later) or one player. */
export async function moodAction(_: ActionState, form: FormData) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    const { name, level, minutes, user } = parse(
      z.object({
        name: z.enum(Object.keys(MOODS) as [MoodName, ...MoodName[]]),
        level: z.coerce.number().int().min(1).max(3),
        minutes: z.coerce.number().int().min(1, 'Mindestens 1 Minute.').max(120, 'Höchstens 120 Minuten.'),
        user: z.string().optional(),
      }),
      form,
    );
    const mood: Mood = { name, level, endsAt: Date.now() + minutes * 60_000, by: actor.username };
    if (user) {
      const target = await db.user.findUnique({ where: { id: user }, select: { id: true, username: true } });
      if (!target) throw new UserError('Spieler nicht gefunden.');
      emitToUser(target.id, 'mood', mood);
      await audit(actor, 'Stimmung', target, `${MOODS[name].label}, ${minutes} Min.`);
      return `${MOODS[name].label} bei ${target.username}.`;
    }
    hub.mood = mood;
    broadcast('mood', mood);
    await audit(actor, 'Stimmung', null, `${MOODS[name].label}, ${minutes} Min., an alle`);
    refresh();
    return `${MOODS[name].label} für alle (${minutes} Min.).`;
  });
}

export async function stopMoodAction(userId: string | null) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    if (userId) {
      emitToUser(userId, 'mood', null);
      await audit(actor, 'Stimmung beendet', null, 'bei einem Spieler');
      return 'Stimmung beim Spieler beendet.';
    }
    hub.mood = null;
    broadcast('mood', null);
    await audit(actor, 'Stimmung beendet', null, 'für alle');
    refresh();
    return 'Stimmung beendet.';
  });
}

/** Chooses the uploaded sound the disco effect plays (null = built-in beat). */
export async function setDiscoSound(id: string | null) {
  return run(async () => {
    const actor = await requireRole('ADMIN');
    if (id && !(await db.fxAsset.count({ where: { id, kind: 'sound' } }))) throw new UserError('Sound nicht gefunden.');
    await db.systemSettings.upsert({ where: { id: 1 }, update: { discoSoundId: id }, create: { id: 1, discoSoundId: id } });
    await audit(actor, 'Disco-Sound', null, id ? 'eigener Sound' : 'eingebauter Beat');
    refresh();
    return id ? 'Disco spielt jetzt deinen Sound.' : 'Disco spielt den eingebauten Beat.';
  });
}
