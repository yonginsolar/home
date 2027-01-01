// Retry only a caller-owned, randomly named, non-overwriting upload.
// No lookup on a first attempt; never treat access or transport errors as absence.
(function (root) {
  'use strict';
  async function digest(blob) {
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }
  async function received(read, file, current, expected) {
    const ensure = () => {
      if (!current()) throw Error('등록 대상이 변경되었습니다.');
    };
    ensure();
    let saved;
    try { saved = await read(); }
    catch (e) {
      ensure();
      const status = Number(e?.statusCode || e?.status);
      if (status === 404 || ((!status || status === 400) &&
          /^(?:NoSuchKey|not_found|Object not found\.?)$/i.test(e?.code || e?.message || ''))) return false;
      throw Error('파일 저장 여부를 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.');
    }
    ensure();
    if (!(saved instanceof Blob) || !saved.size || saved.size !== file.size ||
        await digest(saved) !== (expected || await digest(file))) {
      throw Error('저장된 파일이 선택한 원본과 일치하지 않습니다.');
    }
    ensure();
    return true;
  }
  root.CoopFileRetry = Object.freeze({received});
})(window);
