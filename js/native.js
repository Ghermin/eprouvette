// Pont vers l'application Android (android/…/Bridge.kt). Dans le navigateur, tout répond « unavailable ».
(function (root) {
    'use strict';

    var bridge = root.AndroidBridge || null;

    function blobToBase64(blob) {
        return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(String(reader.result).split(',')[1] || ''); };
            reader.onerror = function () { reject(reader.error); };
            reader.readAsDataURL(blob);
        });
    }

    function call(name) {
        var args = Array.prototype.slice.call(arguments, 1);
        if (!bridge || typeof bridge[name] !== 'function') return 'unavailable';
        try {
            return bridge[name].apply(bridge, args);
        } catch (e) {
            return 'error';
        }
    }

    root.EprouvetteNative = {
        available: !!bridge,
        version: function () { return bridge ? String(call('version')) : ''; },
        versionCode: function () {
            var v = Number(call('versionCode'));
            return isNaN(v) ? 0 : v;
        },
        saveFile: function (name, mime, blob) {
            return blobToBase64(blob).then(function (b64) { return call('saveFile', name, mime, b64); });
        },
        // Écran allumé pendant la lecture d'un test.
        keepAwake: function (on) { call('keepAwake', !!on); },
        // Minuteur du temps d'attente : une notification sonne même appli fermée. slot = un numéro par test,
        // pour que plusieurs tests puissent attendre en même temps.
        startTimer: function (slot, label, seconds) { return call('startTimer', Number(slot), String(label), Math.round(seconds)); },
        cancelTimer: function (slot) { call('cancelTimer', Number(slot)); },
        canInstallPackages: function () { return call('canInstallPackages') === true; },
        requestInstallPermission: function () { call('requestInstallPermission'); },
        installApk: function (blob) {
            return blobToBase64(blob).then(function (b64) { return call('installApk', b64); });
        }
    };
})(window);
