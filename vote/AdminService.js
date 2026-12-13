/*
Version: v1.0.15
Change: 2026-12-13 - Bounded admin reads and conditional symbol updates.
*/
import { supabase } from '../shared/supabase-client.js';

let cachedRuntimeCoopId = null;

async function getRuntimeCoopId() {
    if (cachedRuntimeCoopId) return cachedRuntimeCoopId;
    const { data, error } = await supabase.rpc('get_my_coop_id');
    if (error) {
        console.error('AdminService coop_id 조회 실패:', error);
        return null;
    }
    cachedRuntimeCoopId = data || null;
    return cachedRuntimeCoopId;
}

function withTenantPayload(payload, coopId) {
    if (!coopId || Object.prototype.hasOwnProperty.call(payload, 'coop_id')) return payload;
    return { ...payload, coop_id: coopId };
}

function scopeByTenant(query, coopId) {
    const safeCoopId = String(coopId || '').trim();
    return query.eq('coop_id', safeCoopId || '00000000-0000-0000-0000-000000000000');
}

export async function electionRead(run, controller = new AbortController()) {
    let timer;
    try {
        return await Promise.race([
            Promise.resolve().then(() => run(controller.signal)),
            new Promise((_,reject) => {
                timer = setTimeout(() => {
                    reject(new Error('ELECTION_READ_TIMEOUT'));
                    controller.abort();
                }, 10000);
            })
        ]);
    } finally { clearTimeout(timer); }
}

function checkedRows({data,error}) {
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('ELECTION_LIST_UNAVAILABLE');
    return data;
}

export class AdminService {
    
    // [보안] 관리자 여부 확인 (화면 진입 시 체크용)
    // 실제 보안은 DB RLS가 막아주지만, UX를 위해 1차 체크
// [수정] 관리자 여부 확인 (DB의 is_admin 함수를 직접 호출하여 정확도 100% 확보)
// [AdminService.js 내부]

    // [수정] 관리자 및 선관위 위원 권한 확인
    async isAdmin() {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return false;

        // DB의 새로운 함수(is_election_admin) 호출
        // 이 함수는 coop_officials 테이블을 조회하여 'election_comm' 또는 'admin'인지 확인합니다.
        const { data, error } = await supabase.rpc('is_election_admin');
        
        if (error) {
            console.error("권한 체크 실패:", error);
            return false;
        }
        
        // true면 권한 있음, false면 권한 없음
        return data; 
    }

    // 1. 선거 정보 및 현재 상태 가져오기
// [수정됨] 선거 정보 가져오기 (ID 기반 조회)
    // 기존: 무조건 최근 1개 -> 변경: 요청받은 ID에 해당하는 선거 조회
    async getElectionInfo(electionId, signal) {
        if (!electionId) {
            console.warn("getElectionInfo에 ID가 전달되지 않았습니다.");
            return null;
        }

        const coopId = await getRuntimeCoopId();

        const row = scopeByTenant(supabase
            .rpc('list_timed_elections')
            .select('*'), coopId)
            .eq('id', electionId);
        const {data,error} = await (signal ? row.abortSignal(signal) : row).single();
            
        if (error) throw error;
        return data;
    }

// [수정] 선거 상태 변경 (+ 로그 기록)
    async updateStatus(electionId, newStatus, options = {}) {
        const coopId = await getRuntimeCoopId();
        const payload = { status: newStatus };
        if (Object.prototype.hasOwnProperty.call(options, 'actualClosedAt')) {
            payload.actual_closed_at = options.actualClosedAt;
        }
        if (options.clearActualClosedAt) {
            payload.actual_closed_at = null;
        }

        // 1. 상태 변경
        const { error } = await scopeByTenant(supabase
            .from('elections')
            .update(withTenantPayload(payload, coopId)), coopId)
            .eq('id', electionId);
            
        if (error) throw new Error('상태 변경 실패: ' + error.message);

        // 2. 로그 기록
        await this.logAction(electionId, 'STATUS_CHANGE', `선거 상태를 ${newStatus}로 변경`);
    }

    // 3. 승인 대기중인 후보자 목록 가져오기
    async getPendingCandidates(electionId) {
        const coopId = await getRuntimeCoopId();
        const { data, error } = await scopeByTenant(supabase
            .from('candidates')
            .select(`*, districts(name)`), coopId) // 선거구 이름도 같이
            .eq('election_id', electionId)
            .eq('status', 'PENDING');

        if (error) throw error;
        return data;
    }

    // 4. 후보자 승인/반려 처리
    async reviewCandidate(candidateId, decision) {
        // decision: 'APPROVED' or 'REJECTED'
        const coopId = await getRuntimeCoopId();
        const { error } = await scopeByTenant(supabase
            .from('candidates')
            .update(withTenantPayload({ status: decision }, coopId)), coopId)
            .eq('id', candidateId);
            
        if (error) throw error;
    }

    // 5. [모니터링] 실시간 투표율 집계
    // RLS 때문에 일반 유저는 못 쓰는 쿼리
    async getTurnoutStats(electionId) {
        const { total, current, percent } = await this.getPublishedSummary(electionId);
        return { total, current, percent };
    }

    async getPublishedSummary(electionId, options = {}) {
        let request = supabase.rpc('get_election_admin_summary', { p_election_id: electionId });
        if (options.signal) request = request.abortSignal(options.signal);
        const { data, error } = await request;
        if (error) throw error;
        if (!data || !Number.isSafeInteger(data.total) || !Number.isSafeInteger(data.current)
            || data.total < 0 || data.current < 0 || data.current > data.total) {
            throw new Error('ELECTION_SUMMARY_UNAVAILABLE');
        }
        return data;
    }

    // 6. [개표] 결과 가져오기 (관리자 전용)
    async getTally(electionId, signal) {
        const query = supabase.rpc('get_election_admin_tally', { p_election_id: electionId });
        return checkedRows(await (signal ? query.abortSignal(signal) : query)).map(row => {
            const count = Number(row.vote_count);
            if (row.vote_count == null || String(row.vote_count).trim() === '' || !Number.isSafeInteger(count) || count < 0) {
                throw new Error('ELECTION_TALLY_INVALID');
            }
            return { ...row, vote_count: count };
        });
    }

    async getResults(electionId) {
        const coopId = await getRuntimeCoopId();
        const [tally, districts, candidates] = await Promise.all([
            supabase.rpc('get_election_admin_tally', { p_election_id: electionId }),
            scopeByTenant(supabase.from('districts').select('id,name,vote_type'), coopId).eq('election_id', electionId),
            scopeByTenant(supabase.from('candidates').select('id,name'), coopId).eq('election_id', electionId)
        ]);
        for (const result of [tally, districts, candidates]) if (result.error) throw result.error;
        const districtMap = new Map((districts.data || []).map(row => [row.id, row]));
        const candidateMap = new Map((candidates.data || []).map(row => [row.id, row]));
        return (tally.data || []).map(row => ({ ...row, vote_count: Number(row.vote_count),
            districts: districtMap.get(row.district_id), candidates: candidateMap.get(row.candidate_id) }));
    }

    async getParticipation(electionId, signal) {
        const query = supabase.rpc('get_election_admin_participation', { p_election_id: electionId });
        return checkedRows(await (signal ? query.abortSignal(signal) : query));
    }

    async getElectionMembers(electionId, options = {}) {
        const { data, error } = await supabase.rpc('get_election_admin_members', {
            p_election_id: electionId, p_keyword: options.keyword || null,
            p_member_ids: options.ids || null, p_member_nos: options.memberNos || null
        });
        if (error) throw error;
        return data || [];
    }

    async getCurrentRound(electionId) {
        const election = await this.getElectionInfo(electionId);
        const round = Number(election?.current_round || 1);
        if (!Number.isInteger(round) || round < 1) throw new Error('현재 투표 회차를 확인하지 못했습니다.');
        return round;
    }



// [AdminService.js 내부]

    // [수정] 로그 기록 (테이블명 변경: admin_logs -> vote_admin_logs)
    async logAction(electionId, actionType, details) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const coopId = await getRuntimeCoopId();

        const { error } = await supabase.from('vote_admin_logs').insert(withTenantPayload({
            election_id: electionId,
            admin_email: user.email,
            action_type: actionType,
            details: details
        }, coopId));

        if (error) console.error("로그 저장 실패:", error);
    }

    // [수정] 로그 목록 가져오기 (테이블명 변경: admin_logs -> vote_admin_logs)
    async getLogs(electionId, signal) {
        const coopId = await getRuntimeCoopId();
        if (!coopId) throw new Error('ELECTION_CONTEXT_UNAVAILABLE');
        const query = scopeByTenant(supabase
            .from('vote_admin_logs')  // 여기를 변경
            .select('*'), coopId)
            .eq('election_id', electionId)
            .order('created_at', { ascending: false })
            .limit(50);
        
        return checkedRows(await (signal ? query.abortSignal(signal) : query));
    }

    // [추가] 후보자 목록(기호 포함) 가져오기
    async getCandidates(electionId, signal) {
        const coopId = await getRuntimeCoopId();
        if (!coopId) throw new Error('ELECTION_CONTEXT_UNAVAILABLE');
        const query = scopeByTenant(supabase
            .from('candidates')
            .select(`*, districts(name)`), coopId)
            .eq('election_id', electionId)
            .order('district_id', { ascending: true }) // 선거구별 정렬
            .order('symbol', { ascending: true }); // 기호순 정렬

        return checkedRows(await (signal ? query.abortSignal(signal) : query));
    }

    // [추가] 후보자 승인/반려 (+ 로그)
    async reviewCandidate(candId, decision, candName) {
        const coopId = await getRuntimeCoopId();
        const { error } = await scopeByTenant(supabase
            .from('candidates')
            .update(withTenantPayload({ status: decision }, coopId)), coopId)
            .eq('id', candId);
            
        if (error) throw error;
        
        // 로그 기록 시 electionId가 필요하지만, 
        // 편의상 화면에서 호출 후 별도로 남기거나 여기서 조회해야 함.
        // (MVP에서는 화면단에서 로그 함수를 따로 호출하는 게 빠름)
    }

    // [추가] 후보자 기호 저장
    async updateSymbol(candId, symbol, electionId, expected, signal) {
        const coopId = await getRuntimeCoopId();
        if (!coopId || !electionId || signal.aborted) throw new Error('ELECTION_CONTEXT_UNAVAILABLE');
        let query = scopeByTenant(supabase
            .from('candidates')
            .update({ symbol }), coopId)
            .eq('id', candId).eq('election_id', electionId).eq('status', 'APPROVED');
        query = expected == null ? query.is('symbol', null) : query.eq('symbol', expected);
        const { data, error } = await query.select('id,symbol').abortSignal(signal).maybeSingle();
        if (error) throw error;
        return data;
    }
    // [AdminService.js 내부]

    // [통합] 모든 선거 이력 가져오기 (HTML에서 이 이름을 호출함)
    async getAllElections(signal) {
        const coopId = await getRuntimeCoopId();
        if (!coopId) throw new Error('ELECTION_CONTEXT_UNAVAILABLE');
        const query = scopeByTenant(supabase
            .rpc('list_timed_elections')
            .select('*'), coopId)
            .order('created_at', { ascending: false }); // 최신 선거 우선

        return checkedRows(await (signal ? query.abortSignal(signal) : query));
    }

    // (참고) 만약 getElections() 라는 이름의 함수가 또 있다면 삭제하거나, 
    // 아래와 같이 위 함수를 가리키게 하여 호환성을 유지하세요.
    async getElections() {
        return this.getAllElections();
    }

}
