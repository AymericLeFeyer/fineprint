import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, CardTitle, ErrorText, Input, Label, Textarea } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import {
  PROFILE_FIELDS,
  type Profile,
  type ProfileView,
  type StudioCompany,
} from '../lib/types.ts';

const LABELS: Record<keyof Profile, string> = {
  name: 'Nom / raison sociale',
  legalForm: 'Forme juridique',
  siret: 'SIRET',
  vatNumber: 'N° de TVA intracommunautaire',
  address: 'Adresse',
  contactName: 'Signataire (prénom nom)',
  email: 'E-mail',
  phone: 'Téléphone',
  signature: 'Signature des messages',
  notes: 'À savoir sur moi',
};

const HINTS: Partial<Record<keyof Profile, string>> = {
  signature: 'Ajoutée telle quelle à la fin des messages préparés par l’agent.',
  notes: 'Statut (micro-entreprise, TVA non applicable…), audience, ce que l’agent doit savoir.',
};

const MULTILINE = new Set<keyof Profile>(['address', 'signature', 'notes']);

const fromStudio = (field: keyof Profile, studio: StudioCompany | null): string =>
  studio && field in studio ? studio[field as keyof StudioCompany] : '';

const ProfileForm = ({ view }: { view: ProfileView }) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Profile>(view.local);
  const dirty = PROFILE_FIELDS.some((field) => form[field] !== view.local[field]);
  const save = useMutation({
    mutationFn: () => api.updateProfile(form),
    onSuccess: (next) => queryClient.setQueryData(['profile'], next),
  });

  const field = (key: keyof Profile) => {
    const inherited = fromStudio(key, view.studio);
    const props = {
      value: form[key],
      onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
      // Un champ vide reprend la valeur du studio : on la montre en filigrane.
      placeholder: inherited,
    };
    return (
      <label key={key} className="block">
        <Label hint={!form[key] && inherited ? '· depuis le Creator Studio' : undefined}>
          {LABELS[key]}
        </Label>
        {MULTILINE.has(key) ? (
          <Textarea {...props} rows={key === 'address' ? 2 : 3} className="min-h-0" />
        ) : (
          <Input {...props} />
        )}
        {HINTS[key] ? <span className="mt-1 block text-xs text-muted">{HINTS[key]}</span> : null}
      </label>
    );
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <Card>
        <CardTitle>Société</CardTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('name')}
          {field('legalForm')}
          {field('siret')}
          {field('vatNumber')}
        </div>
        <div className="mt-3">{field('address')}</div>
      </Card>
      <Card>
        <CardTitle>Contact et signature</CardTitle>
        <div className="grid gap-3 sm:grid-cols-3">
          {field('contactName')}
          {field('email')}
          {field('phone')}
        </div>
        <div className="mt-3 space-y-3">
          {field('signature')}
          {field('notes')}
        </div>
      </Card>
      <ErrorText error={save.error} />
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={!dirty} loading={save.isPending}>
          Enregistrer
        </Button>
      </div>
    </form>
  );
};

export const ProfilePage = () => {
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.profile() });
  const refresh = useMutation({
    mutationFn: () => api.profile(true),
    onSuccess: (next) => queryClient.setQueryData(['profile'], next),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Mes infos</h1>
          <p className="max-w-2xl text-sm text-muted">
            L’agent s’en sert pour vérifier que le contrat est au bon nom et pour signer tes
            messages. Un champ laissé vide reprend la fiche société du Creator Studio (Légal).
          </p>
        </div>
        <Button onClick={() => refresh.mutate()} loading={refresh.isPending}>
          <RefreshCw className="size-4" /> Relire le studio
        </Button>
      </div>

      {profile.data?.studioError ? (
        <p className="rounded-lg bg-warn/15 px-3 py-2 text-sm">
          Fiche société du studio indisponible : {profile.data.studioError}
        </p>
      ) : null}
      <ErrorText error={profile.error} />

      {/* Remonté à chaque relecture du studio, pour que les filigranes suivent. */}
      {profile.data ? (
        <ProfileForm key={JSON.stringify(profile.data.studio)} view={profile.data} />
      ) : null}
    </div>
  );
};
