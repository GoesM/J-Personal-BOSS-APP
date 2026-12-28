'use strict';

// Electron on Linux can report a working cipher backed by a shared plaintext
// password. Never save API or repository credentials through that fallback.
function requireCredentialStore(vault){
  if(!vault?.isEncryptionAvailable()||vault.getSelectedStorageBackend?.()==='basic_text'){
    const hint=typeof process!=='undefined'&&process.platform==='linux'
      ?'请启用并解锁 GNOME 密钥环或 KWallet 后重启应用。':'';
    throw Error('系统加密服务不可用，未保存凭据。'+hint);
  }
}

module.exports={requireCredentialStore};
