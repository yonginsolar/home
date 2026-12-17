/*
Version: v1.0.22
Change: 2026-12-17 - Clean public profile photos only when selected.
*/
import { supabase } from '../shared/supabase-client.js';
export { supabase };

let loading;
 export async function prepareCandidatePhoto(file){
  if(file.size>12*1024*1024)throw Error('프로필 사진은 12MB를 초과할 수 없습니다.');
  if(file?.type&&!/^image\/(?:jpeg|webp|png)$/.test(file.type))return file;
  if(!window.CoopPhotoMetadata){
   if(!loading)loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const timer=setTimeout(()=>finish(false),8000);
    function finish(ok){
     clearTimeout(timer);script.onload=script.onerror=null;
     if(ok)resolve();
     else{script.remove();reject(Error('사진 처리 기능을 불러오지 못했습니다. 다시 시도해 주세요.'));}
    }
    script.src='/shared/photo_metadata_v1.js?v=cf-e043c42a5747a2eca17c95332e986dea';
    script.integrity='sha384-C1ajfZS/NZmZCC36DFOQL9Gw1KNPUaNktORxqfwVOgh/diH7Lm7dCFBk8hkOC+vy';script.crossOrigin='anonymous';
    script.onload=()=>finish(window.CoopPhotoMetadata?.version==='1.0.0');
    script.onerror=()=>finish(false);document.head.append(script);
   }).finally(()=>{loading=null;});
   await loading;
  }
  return window.CoopPhotoMetadata.clean(file,{stillOnly:true});
 }

let cachedRuntimeCoopId = null;

async function getRuntimeCoopId() {
    if (cachedRuntimeCoopId) return cachedRuntimeCoopId;
    const { data, error } = await supabase.rpc('get_my_coop_id');
    if (error) {
        console.error('ElectionService coop_id 조회 실패:', error);
        return null;
    }
    cachedRuntimeCoopId = data || null;
    return cachedRuntimeCoopId;
}

function getStoredActiveProfileId() {
    try {
        return String(window.sessionStorage?.getItem('lastActiveProfile') || '').trim();
    } catch (_) {
        return '';
    }
}

export async function resolveCurrentMemberProfileId(authUserId, coopId) {
    const safeAuthUserId = String(authUserId || '').trim();
    const safeCoopId = String(coopId || '').trim();
    if (!safeAuthUserId || !safeCoopId) return null;

    const storedProfileId = getStoredActiveProfileId();
    if (storedProfileId) {
        const { data: storedProfile } = await scopeByTenant(supabase
            .from('coop_members')
            .select('id'), safeCoopId)
            .eq('id', storedProfileId)
            .maybeSingle();
        if (storedProfile?.id) return storedProfile.id;
    }

    const { data: linkedProfile } = await scopeByTenant(supabase
        .from('coop_members')
        .select('id'), safeCoopId)
        .eq('auth_user_id', safeAuthUserId)
        .maybeSingle();
    if (linkedProfile?.id) return linkedProfile.id;

    const { data: legacyProfile } = await scopeByTenant(supabase
        .from('coop_members')
        .select('id'), safeCoopId)
        .eq('id', safeAuthUserId)
        .maybeSingle();
    return legacyProfile?.id || null;
}

function withTenantPayload(payload, coopId) {
    if (!coopId || Object.prototype.hasOwnProperty.call(payload, 'coop_id')) return payload;
    return { ...payload, coop_id: coopId };
}

function scopeByTenant(query, coopId) {
    const safeCoopId = String(coopId || '').trim();
    return query.eq('coop_id', safeCoopId || '00000000-0000-0000-0000-000000000000');
}

export const DISTRICT_VOTE_STATE = Object.freeze({
    BINARY: 'BINARY',
    CONTESTED: 'CONTESTED',
    UNCONTESTED: 'UNCONTESTED',
    NO_CANDIDATE: 'NO_CANDIDATE'
});

export function normalizeDistrictQuota(quota) {
    const parsed = Number(quota);
    if (!Number.isFinite(parsed) || parsed < 1) return 1;
    return Math.floor(parsed);
}

export function classifyDistrictVoteState({ voteType, quota, candidateCount }) {
    const type = String(voteType || '').toUpperCase();
    const safeQuota = normalizeDistrictQuota(quota);
    const safeCount = Number.isFinite(Number(candidateCount)) ? Number(candidateCount) : 0;

    if (type === 'BINARY') return DISTRICT_VOTE_STATE.BINARY;
    if (safeCount <= 0) return DISTRICT_VOTE_STATE.NO_CANDIDATE;
    if (safeCount <= safeQuota) return DISTRICT_VOTE_STATE.UNCONTESTED;
    return DISTRICT_VOTE_STATE.CONTESTED;
}

export function isDistrictVotingRequired(state) {
    return state === DISTRICT_VOTE_STATE.BINARY || state === DISTRICT_VOTE_STATE.CONTESTED;
}

export function buildElectionVoteSummary(districts = [], candidates = []) {
    const candidateCountMap = new Map();
    (candidates || []).forEach((candidate) => {
        const districtId = candidate?.district_id;
        if (!districtId) return;
        candidateCountMap.set(districtId, (candidateCountMap.get(districtId) || 0) + 1);
    });

    const states = (districts || []).map((district) => {
        const districtId = district?.id;
        const candidateCount = districtId ? (candidateCountMap.get(districtId) || 0) : 0;
        const quota = normalizeDistrictQuota(district?.quota);
        const state = classifyDistrictVoteState({
            voteType: district?.vote_type,
            quota,
            candidateCount
        });

        return {
            district,
            districtId,
            voteType: district?.vote_type || '',
            quota,
            candidateCount,
            state,
            requiresVoting: isDistrictVotingRequired(state)
        };
    });

    const requiresVotingDistricts = states.filter((row) => row.requiresVoting);
    const uncontestedDistricts = states.filter((row) => row.state === DISTRICT_VOTE_STATE.UNCONTESTED);
    const noCandidateDistricts = states.filter((row) => row.state === DISTRICT_VOTE_STATE.NO_CANDIDATE);
    const binaryDistricts = states.filter((row) => row.state === DISTRICT_VOTE_STATE.BINARY);
    const contestedDistricts = states.filter((row) => row.state === DISTRICT_VOTE_STATE.CONTESTED);

    return {
        states,
        requiresVotingDistricts,
        uncontestedDistricts,
        noCandidateDistricts,
        binaryDistricts,
        contestedDistricts,
        hasVotingRequired: requiresVotingDistricts.length > 0
    };
}

/**
 * ElectionService: 선거 관련 모든 데이터 로직을 담당하는 클래스
 */
export class ElectionService {

    constructor() {
        this.currentUser = null; // auth.users 정보
        this.memberProfile = null; // coop_members 정보
        this.voterInfo = null; // election_voters 정보 (선거구 포함)
        this.currentCoopId = null;
    }

    /**
     * [1] 시스템 초기화 및 사용자 로드
     */
    async initialize() {
        const { data: { user }, error } = await supabase.auth.getUser();

        if (error || !user) {
            console.log('비로그인 상태입니다.');
            return null;
        }

        this.currentUser = user;
        this.currentCoopId = await getRuntimeCoopId();
        // Formal ballots belong to the authenticated member, not an active family profile.
        // The submit RPC resolves the same identity; no client-supplied proxy voter ID.
        const { data: resolvedProfileId, error: identityError } = await supabase.rpc('get_my_member_profile_id');
        if (identityError) throw new Error('조합원 정보를 확인하지 못했습니다. 잠시 후 다시 시도해주세요.');
        if (!resolvedProfileId) {
            throw new Error('현재 조합에서 연결된 조합원 정보를 찾을 수 없습니다.');
        }

        // 1-2. 조합원 상세 정보 가져오기
        const { data: profile, error: profileError } = await scopeByTenant(supabase
            .from('coop_members')
            .select('*'), this.currentCoopId)
            .eq('id', resolvedProfileId)
            .single();

        if (profileError) {
            console.error('조합원 정보 로드 실패:', profileError);
            throw new Error('조합원 정보를 찾을 수 없습니다.');
        }

        this.memberProfile = profile;
        return this.memberProfile;
    }

/**
     * [2] 현재 진행 중인 모든 선거 가져오기 (수정됨)
     * - 기존: 최신 1개만 강제 로드 (삭제함)
     * - 변경: OPEN 또는 NOMINATION 상태인 '모든' 선거를 배열로 반환
     */
    async getActiveElections() {
        if (!this.currentCoopId) this.currentCoopId = await getRuntimeCoopId();
        const { data, error } = await scopeByTenant(supabase
            .rpc('list_timed_elections')
            .select('*'), this.currentCoopId)
            .in('status', ['OPEN', 'NOMINATION'])
            .order('created_at', { ascending: false }); // 최신순 정렬은 유지하되 목록 전체 반환

        if (error) {
            console.error('선거 목록 조회 실패:', error);
            throw new Error('선거 목록을 불러오지 못했습니다.');
        }
        return data || [];
    }

/**
     * [3] 나의 투표용지 목록 가져오기 (최종 수정)
     * - district.is_common 컬럼을 사용하여 확실하게 정렬
     * - false(지역구) -> 앞 / true(비례/추천) -> 뒤
     */
    async getMyBallotList(electionId, round) {
        if (!this.memberProfile) await this.initialize();
        if (!this.currentCoopId) this.currentCoopId = await getRuntimeCoopId();
        if (!Number.isInteger(round) || round < 1) throw new Error('현재 투표 회차를 확인하지 못했습니다. 다시 열어주세요.');

        // 1. 선거인 명부 조회
        const { data: voterList, error: voterError } = await scopeByTenant(supabase
            .from('election_voters')
            .select('district_id'), this.currentCoopId)
            .eq('election_id', electionId)
            .eq('member_uuid', this.memberProfile.id);

        if (voterError) throw new Error('선거인 명부를 확인하지 못했습니다. 다시 시도해 주세요.');
        if (!voterList || voterList.length === 0) {
            throw new Error('귀하는 이번 선거의 선거구에 배정되지 않았습니다.');
        }

        // 2. 상세 정보 병렬 조회
        const ballots = await Promise.all(voterList.map(async (voter) => {
            const districtId = voter.district_id;

            // [중요 1] is_common 컬럼을 반드시 가져와야 정렬이 가능함
            const { data: district, error: districtError } = await scopeByTenant(supabase
                .from('districts')
                .select('name, vote_type, quota, is_common'), this.currentCoopId)
                .eq('id', districtId)
                .single();
            if (districtError || !district) throw new Error('선거구 정보를 확인하지 못했습니다. 다시 시도해주세요.');

            // 후보자 목록 조회
            let candidates = [];
            if (district.vote_type === 'CANDIDATE') {
                const { data: candData, error: candidateError } = await scopeByTenant(supabase
                    .from('candidates')
                    .select('*'), this.currentCoopId)
                    .eq('election_id', electionId)
                    .eq('district_id', districtId)
                    .eq('status', 'APPROVED')
                    .order('name', { ascending: true });
                if (candidateError) throw new Error('후보 목록을 확인하지 못했습니다. 다시 시도해주세요.');
                candidates = candData || [];
            }

            // 투표 여부 확인
            const { data: logData, error: logError } = await scopeByTenant(supabase
                .from('vote_logs')
                .select('id'), this.currentCoopId)
                .eq('election_id', electionId)
                .eq('district_id', districtId)
                .eq('member_uuid', this.memberProfile.id)
                .eq('round', round)
                .maybeSingle();
            if (logError) throw new Error('투표 참여 여부를 확인하지 못했습니다. 다시 시도해주세요.');

            const ballotState = classifyDistrictVoteState({
                voteType: district.vote_type,
                quota: district.quota,
                candidateCount: candidates.length
            });
            const requiresVoting = isDistrictVotingRequired(ballotState);
            const isUncontested = ballotState === DISTRICT_VOTE_STATE.UNCONTESTED;

            return {
                district_id: districtId,
                district: district,
                candidates: candidates,
                hasVoted: !!logData,
                isUncontested: isUncontested,
                ballotState: ballotState,
                requiresVoting: requiresVoting
            };
        }));

        // [중요 2] 확실한 정렬 로직 (Boolean -> Number 변환)
        ballots.sort((a, b) => {
            // true면 1점(뒤), false나 null이면 0점(앞)
            const scoreA = (a.district.is_common === true) ? 1 : 0;
            const scoreB = (b.district.is_common === true) ? 1 : 0;

            // 점수가 다르면 점수 차이로 정렬 (0 - 1 = -1 이므로 0이 앞으로 옴)
            if (scoreA !== scoreB) {
                return scoreA - scoreB;
            }

            // 점수가 같으면(둘 다 지역구거나 둘 다 비례면) 이름순 정렬
            return (a.district.name || '').localeCompare(b.district.name || '');
        });

        return ballots;
    }

    /**
     * [4] 투표 제출 (RPC 호출)
     */
    async submitVote({ electionId, districtId, round, candidateId, choice }) {
        const { data, error } = await supabase.rpc('submit_vote', {
            p_election_id: electionId,
            p_district_id: districtId,
            p_round: round,
            p_candidate_id: candidateId || null,
            p_choice: choice || null
        });

        if (error) {
            console.error('투표 제출 에러:', error);
            const messages = {
                AUTH_REQUIRED: '로그인 후 다시 시도해주세요.',
                MEMBER_REQUIRED: '정조합원 정보를 확인해주세요.',
                ELECTION_NOT_OPEN: '현재 투표가 진행 중인 선거가 아닙니다.',
                VOTE_NOT_IN_PERIOD: '현재는 투표 기간이 아닙니다.',
                VOTE_PERIOD_REQUIRED: '투표 기간이 설정되지 않았습니다. 사무국으로 문의해주세요.',
                INVALID_ROUND: '투표 회차가 바뀌었습니다. 선거를 다시 열어주세요.',
                NOT_ASSIGNED: '해당 선거구에 배정되지 않았습니다.',
                ALREADY_VOTED: '이미 이번 회차의 투표를 마쳤습니다.'
            };
            throw new Error(messages[error.message] || '투표를 저장하지 못했습니다. 선거를 다시 열어 확인해주세요.');
        }

        return true;
    }

// ============================================================
    // [1] 기존 applyCandidate 함수를 이걸로 통째로 교체하세요.
    // ============================================================
    async applyCandidate({ electionId, districtId, name, photoFile, manifesto }) {
        if (!this.currentCoopId) this.currentCoopId = await getRuntimeCoopId();
        // 1. 로그인된 유저 ID 가져오기
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error('로그인 세션이 만료되었습니다. 다시 로그인해주세요.');
        const userId = session.user.id;
        const { data: memberId, error: memberError } = await supabase.rpc('get_my_member_profile_id');
        if (memberError || !memberId) throw new Error('연결된 조합원 정보를 확인하지 못했습니다.');

        // 2. 사진 업로드 수행 (아래 uploadCandidatePhoto 함수 호출)
        let photoUrl = null;
        try {
            if (photoFile) {
                photoUrl = await this.uploadCandidatePhoto(photoFile, userId);
            } else {
                throw new Error('프로필 사진은 필수입니다.');
            }
        } catch (uploadError) {
            // 업로드 실패 시 더 진행하지 않고 중단
            throw new Error(uploadError.message);
        }

        // 3. DB에 후보자 정보 저장
        const { data, error } = await supabase
            .from('candidates')
            .insert(withTenantPayload({
                election_id: electionId,
                district_id: districtId,
                member_uuid: memberId,
                name: name,
                photo_url: photoUrl,     // 업로드된 이미지 URL
                manifesto: manifesto,
                status: 'PENDING',       // 승인 대기 상태
                created_at: new Date().toISOString()
            }, this.currentCoopId))
            .select();

        if (error) {
            console.error('DB Insert Error:', error);
            throw new Error('신청서 저장 중 오류가 발생했습니다: ' + error.message);
        }

        return data;
    } // End of applyCandidate


    // ============================================================
    // [2] 이 함수를 클래스 내부에 새로 추가하세요. (실제 업로드 로직)
    // ============================================================
    async uploadCandidatePhoto(file, userId, current=()=>true) {
        file = await prepareCandidatePhoto(file);
        if (!current()) throw new Error('신청 대상을 다시 확인해주세요.');
        // [중요] Supabase 대시보드 > Storage에 만든 버킷 이름과 토씨 하나 틀리지 않고 똑같아야 합니다.
        const BUCKET_NAME = 'candidates';

        // 1. 파일명 난수화 (한글 파일명 오류 방지 및 중복 방지)
        // 예: userId/173000123_xYz123.jpg
        const fileExt = file.name.split('.').pop();
        const randomStr = Math.random().toString(36).substring(2, 10);
        const fileName = `${Date.now()}_${randomStr}.${fileExt}`;
        const filePath = `${userId}/${fileName}`; // 유저 ID 폴더 안에 저장

        // 2. Supabase Storage에 업로드
        const { error: uploadError } = await supabase.storage
            .from(BUCKET_NAME)
            .upload(filePath, file, {
                cacheControl: '3600',
                upsert: false
            });

        if (uploadError) {
            console.error('Storage Upload Error:', uploadError);
            // 버킷이 없을 때 명확한 에러 메시지 전달
            if (uploadError.message.includes('Bucket not found') || uploadError.error === 'Bucket not found') {
                throw new Error(`스토리지 버킷(${BUCKET_NAME})이 존재하지 않습니다. 관리자에게 문의하세요.`);
            }
            throw new Error('사진 업로드 실패: ' + uploadError.message);
        }

        // 3. 업로드된 파일의 공개 URL 가져오기
        const { data } = supabase.storage
            .from(BUCKET_NAME)
            .getPublicUrl(filePath);

        return data.publicUrl;
    } // End of uploadCandidatePhoto
    // [ElectionService.js 클래스 내부에 추가]

    /**
     * 증빙서류 비공개 업로드 (Private Bucket)
     * @param {File} file
     * @param {string} userId
     */
    async uploadProofDoc(file, userId) {
        const BUCKET_NAME = 'candidate_proofs'; // Private Bucket

        try {
            // 파일명 난수화
            const fileExt = file.name.split('.').pop();
            const fileName = `${Date.now()}_proof_${Math.random().toString(36).substring(2, 8)}.${fileExt}`;
            const filePath = `${userId}/${fileName}`;

            const { error } = await supabase.storage
                .from(BUCKET_NAME)
                .upload(filePath, file, {
                    upsert: true
                });

            if (error) throw error;

            // Private 버킷은 publicUrl이 없음. 대신 저장된 경로(path)를 리턴하여 DB에 저장.
            // 나중에 다운로드할 때 createSignedUrl(filePath)로 접근해야 함.
            return filePath;

        } catch (e) {
            throw new Error('증빙서류 업로드 실패: ' + e.message);
        }
    }

} // End of ElectionService class
