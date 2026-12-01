import { verifyActor } from '../_shared/coopco_phase3_edge.ts';
import { makePhoneHandler } from './handler.ts';

const env=(key:string)=>Deno.env.get(key);
Deno.serve(makePhoneHandler(env,req=>verifyActor(req,env)));
