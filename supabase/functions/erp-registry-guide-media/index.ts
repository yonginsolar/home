import { createRegistryMediaHandler } from './handler.mjs';
// This module is generated in a private deployment directory, never in Git.
import { media } from './media.generated.mjs';

Deno.serve(createRegistryMediaHandler({
  baseUrl:Deno.env.get('SUPABASE_URL'),
  publicKey:Deno.env.get('SUPABASE_ANON_KEY'),
  media,
}));
