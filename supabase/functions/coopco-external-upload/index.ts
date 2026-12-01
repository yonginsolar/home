import { verifyActor } from '../_shared/coopco_phase3_edge.ts';
import { makeUploadHandler } from './handler.ts';

const env=(key:string)=>Deno.env.get(key);
Deno.serve(makeUploadHandler(env,req=>verifyActor(req,env)));
