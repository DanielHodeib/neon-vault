import type { User } from '@prisma/client';
import { announceAction, clearChatAction } from '@/app/actions/adminServer';
import { FormButton } from '@/components/FormButton';
import { EventForm } from './EventForm';
import { ActionForm, Section, SubmitButton } from '@/components/ui';
import { hub } from '@/lib/hub';
import { atLeast } from '@/lib/roles';

export async function LiveTab({ actor }: { actor: User }) {
  const isAdmin = atLeast(actor.role, 'ADMIN');
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Section title="Ankündigung" pad>
        <ActionForm action={announceAction} className="space-y-3">
          <textarea className="input h-auto py-2" name="message" rows={3} maxLength={300} placeholder="Nachricht an alle – erscheint als Einblendung" required />
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" name="persist" className="h-4 w-4 accent-[var(--accent)]" /> Auch als Benachrichtigung speichern
          </label>
          <SubmitButton className="btn-primary">Senden</SubmitButton>
        </ActionForm>
      </Section>

      <Section title="Chat" pad>
        <p className="mb-3 text-sm text-muted">{hub.chat.length} Nachrichten im Verlauf. Einzelne Spieler schaltest du im Tab „Spieler“ stumm.</p>
        <FormButton action={clearChatAction} confirm="Den Chat für alle leeren?" className="btn-secondary">Chat leeren</FormButton>
      </Section>

      {isAdmin && (
        <>
          <Section title="Globales Event" pad className="lg:col-span-2">
            <EventForm
              running={hub.event && { label: hub.event.label, description: hub.event.description, endsAt: hub.event.endsAt }}
              auto={{ on: hub.autoEvents, nextAt: hub.nextAutoAt }}
            />
          </Section>
        </>
      )}

    </div>
  );
}
