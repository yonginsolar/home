import {createGuideHandler} from './handler.mjs';
import {pages,media} from './content.mjs';
import {chapters,chapterMedia} from './chapters.mjs';

import {withMeetingChapter} from './meeting_chapter.mjs';

Deno.serve(createGuideHandler({
  baseUrl:Deno.env.get('SUPABASE_URL'),
  publicKey:Deno.env.get('SUPABASE_ANON_KEY'),
  pages, media, chapters:withMeetingChapter(chapters), chapterMedia,
}));
