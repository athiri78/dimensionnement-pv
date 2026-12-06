/* Moteur de calcul — reproduit les formules du classeur Dimensionnement_PV_autonome.xlsx */
(function (root) {
  "use strict";

  var SECTIONS = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120];
  var IZ = [24, 33, 45, 58, 80, 107, 138, 171, 209, 269, 328, 382];
  var CALIBRES = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315];

  function defaults() {
    return {
      client: { nom: "Exemple – M. Alaoui", site: "Casablanca", date: "2026-10-28" },
      appareils: [
        { nom: "Réfrigérateur", n: 1, p: 90, t: 8, type: "AC", sim: "Oui", kd: 4 },
        { nom: "Éclairage LED", n: 8, p: 10, t: 5, type: "AC", sim: "Oui", kd: 1 },
        { nom: "Téléviseur", n: 1, p: 80, t: 4, type: "AC", sim: "Oui", kd: 1 },
        { nom: "Ordinateur portable", n: 1, p: 60, t: 6, type: "AC", sim: "Oui", kd: 1 },
        { nom: "Pompe à eau", n: 1, p: 500, t: 1, type: "AC", sim: "Oui", kd: 3 },
        { nom: "Ventilateur DC", n: 2, p: 25, t: 6, type: "DC", sim: "Oui", kd: 1 }
      ],
      pan: { pc: 450, voc: 49.5, vmpp: 41.5, isc: 11.6, impp: 10.85, bvoc: -0.27, gp: -0.35, noct: 45,
             psh: 3.5, tmin: 5, tmax: 40, kpertes: 0.85, ksecu: 1.1, kisc: 1.25, ns: 2, np: 2 },
      bat: { vsys: 48, tech: "LiFePO4", vb: 12.8, cb: 100, idis: 100, ich: 50,
             dod: 0.8, eta: 0.95, jours: 2, kt: 1, tol: 0.1 },
      reg: { tech: "MPPT", vpvmax: 150, vmin: 55, vmax: 140, iout: 70, ppvmax: 4000, iscmax: 35, nreg: 1,
             eta: 0.97, k: 1.25 },
      ond: { s: 3000, p: 2400, speak: 6000, vinmin: 40, vinmax: 64, vout: 230, eta: 0.93, cos: 0.8, k: 1.25 },
      cab: { rho20: 0.0172, alpha: 0.00393, t: 70, kcorr: 0.85,
             l: [10, 15, 2, 1.5, 10], du: [0.01, 0.01, 0.01, 0.01, 0.03] }
    };
  }

  function num(x) { var v = parseFloat(String(x).replace(",", ".")); return isFinite(v) ? v : 0; }
  function firstIndexGE(arr, v) { for (var i = 0; i < arr.length; i++) if (arr[i] >= v) return i; return -1; }

  function compute(d) {
    var r = {};
    // ---- Consommation
    var Ej = 0, Eac = 0, Edc = 0, Ptot = 0, Pac = 0, Pdc = 0, surc = 0;
    r.appareils = d.appareils.map(function (a) {
      var n = num(a.n), p = num(a.p), t = num(a.t), e = n * p * t;
      Ej += e; Ptot += n * p;
      if (a.type === "AC") Eac += e; else if (a.type === "DC") Edc += e;
      if (a.sim === "Oui") {
        if (a.type === "AC") { Pac += n * p; surc = Math.max(surc, n * p * (num(a.kd) - 1)); }
        else if (a.type === "DC") Pdc += n * p;
      }
      return e;
    });
    r.Ej = Ej; r.Eac = Eac; r.Edc = Edc; r.Ptot = Ptot; r.Pac = Pac; r.Pdc = Pdc; r.surc = surc; r.Ppointe = Pac + surc;

    // ---- Panneaux
    var P = d.pan, B = d.bat, R = d.reg, O = d.ond, C = d.cab;
    var ns = num(P.ns), np = num(P.np);
    r.kTmin = 1 + num(P.bvoc) / 100 * (num(P.tmin) - 25);
    r.Tcell = num(P.tmax) + (num(P.noct) - 20) / 800 * 1000;
    r.kTmaxV = 1 + num(P.bvoc) / 100 * (r.Tcell - 25);
    r.kP = 1 + num(P.gp) / 100 * (r.Tcell - 25);
    r.Ebesoin = Eac / num(O.eta) + Edc;
    r.Eprod = r.Ebesoin * num(P.ksecu) / (num(R.eta) * num(B.eta) * num(P.kpertes));
    r.PcReq = r.Eprod / (num(P.psh) * r.kP);
    r.Nmin = Math.ceil(r.PcReq / num(P.pc) - 1e-9);
    r.Ntot = ns * np;
    r.Ppv = r.Ntot * num(P.pc);
    r.VocMax = ns * num(P.voc) * r.kTmin;
    r.Vop = ns * num(P.vmpp);
    r.VopTmax = ns * num(P.vmpp) * r.kTmaxV;
    r.VopTmin = ns * num(P.vmpp) * r.kTmin;
    r.IscChamp = np * num(P.isc);
    r.Ibranche = num(P.kisc) * num(P.isc);
    r.Ichamp = num(P.kisc) * r.IscChamp;

    // ---- Batteries
    var vsys = num(B.vsys);
    r.Estock = r.Ebesoin * num(B.jours) / (num(B.dod) * num(B.kt));
    r.Creq = r.Estock / vsys;
    r.Nbs = Math.ceil(vsys / num(B.vb) - 1e-9);
    r.Nbp = Math.ceil(r.Creq / num(B.cb) - 1e-9);
    r.Nb = r.Nbs * r.Nbp;
    r.Vparc = r.Nbs * num(B.vb);
    r.Cinst = r.Nbp * num(B.cb);
    r.Einst = r.Cinst * r.Vparc / 1000;
    r.Aut = r.Cinst * r.Vparc * num(B.dod) * num(B.kt) / r.Ebesoin;
    r.IdisParc = r.Nbp * num(B.idis);
    r.IchParc = r.Nbp * num(B.ich);

    // ---- Régulateur
    r.Ie = num(R.k) * r.Ppv / vsys;
    r.NregMin = Math.max(Math.ceil(r.Ie / num(R.iout) - 1e-9), Math.ceil(r.Ppv / num(R.ppvmax) - 1e-9), Math.ceil(r.IscChamp / num(R.iscmax) - 1e-9));
    r.NsMax1 = Math.floor(num(R.vpvmax) / (num(P.voc) * r.kTmin) + 1e-9);
    r.NsMax2 = Math.floor(num(R.vmax) / (num(P.vmpp) * r.kTmin) + 1e-9);
    r.NsMin = Math.ceil(num(R.vmin) / (num(P.vmpp) * r.kTmaxV) - 1e-9);
    r.NsPlage = r.NsMin + " à " + Math.min(r.NsMax1, r.NsMax2);

    // ---- Onduleur
    r.Sreq = Pac / num(O.cos) * num(O.k);
    r.SpeakReq = r.Ppointe / num(O.cos);
    r.PdcOnd = Pac / num(O.eta);
    r.IdcOnd = num(O.p) / (num(O.eta) * num(O.vinmin));
    r.IacOnd = num(O.s) / num(O.vout);

    // ---- Câbles
    var rho = num(C.rho20) * (1 + num(C.alpha) * (num(C.t) - 20));
    r.rho = rho;
    var kc = num(C.kcorr);
    var defs = [
      ["1. Branche PV (modules → boîte de jonction)", "DC", r.Ibranche, r.Vop, 1],
      ["2. Champ PV → régulateur", "DC", r.Ichamp, r.Vop, 1],
      ["3. Régulateur → batteries", "DC", r.Ie, vsys, 1],
      ["4. Batteries → onduleur", "DC", r.IdcOnd, vsys, 1],
      ["5. Onduleur → tableau AC", "AC", r.IacOnd, num(O.vout), num(O.cos)]
    ];
    r.cables = defs.map(function (c, i) {
      var I = c[2], U = c[3], cos = c[4], L = num(C.l[i]), du = num(C.du[i]);
      var dUv = U * du;
      var Scalc = dUv === 0 ? 0 : 2 * rho * L * I * cos / dUv;
      var ci = firstIndexGE(CALIBRES, I);
      var calibre = ci < 0 ? null : CALIBRES[ci];
      var sec = null, iz = null, duReel = null, ok = false;
      if (calibre !== null) {
        var s1 = firstIndexGE(SECTIONS, Scalc);
        var izc = IZ.map(function (x) { return x * kc; });
        var s2 = firstIndexGE(izc, calibre);
        if (s1 >= 0 && s2 >= 0) {
          sec = Math.max(SECTIONS[s1], SECTIONS[s2]);
          iz = izc[SECTIONS.indexOf(sec)];
          duReel = 2 * rho * L * I * cos / sec / U;
          ok = calibre <= iz && duReel <= du;
        }
      }
      return { nom: c[0], type: c[1], I: I, U: U, L: L, du: du, dUv: dUv, cos: cos, Scalc: Scalc,
               calibre: calibre, section: sec, iz: iz, duReel: duReel, ok: ok };
    });
    r.cablesAlertes = r.cables.filter(function (c) { return !c.ok; }).length;

    // ---- Compatibilité
    var nreg = num(R.nreg);
    function chk(label, v, op, lim, unit) {
      var ok = op === "<=" ? v <= lim + 1e-9 : v >= lim - 1e-9;
      return { label: label, v: v, op: op, lim: lim, unit: unit, ok: ok };
    }
    r.checks = [
      chk("Tension à vide max. du champ PV (T_min) ≤ tension d'entrée max. du régulateur", r.VocMax, "<=", num(R.vpvmax), "V"),
      chk("Tension de fonctionnement du champ à T_max ≥ seuil MPPT minimal", r.VopTmax, ">=", num(R.vmin), "V"),
      chk("Tension de fonctionnement du champ à T_min ≤ seuil MPPT maximal", r.VopTmin, "<=", num(R.vmax), "V"),
      chk("Courant de court-circuit du champ ≤ courant d'entrée admissible du régulateur", r.IscChamp, "<=", num(R.iscmax) * nreg, "A"),
      chk("Puissance PV installée ≤ puissance PV max. admissible du régulateur", r.Ppv, "<=", num(R.ppvmax) * nreg, "W"),
      chk("Courant de charge de dimensionnement ≤ courant de sortie du régulateur", r.Ie, "<=", num(R.iout) * nreg, "A"),
      chk("Puissance PV installée ≥ puissance PV requise", r.Ppv, ">=", r.PcReq, "Wc"),
      chk("Tension du système ≥ tension d'entrée DC min. de l'onduleur", vsys, ">=", num(O.vinmin), "V"),
      chk("Tension du système ≤ tension d'entrée DC max. de l'onduleur", vsys, "<=", num(O.vinmax), "V"),
      chk("Écart relatif tension du parc / tension système ≤ tolérance", Math.abs(r.Vparc - vsys) / vsys, "<=", num(B.tol), "-"),
      chk("Capacité installée ≥ capacité requise", r.Cinst, ">=", r.Creq, "Ah"),
      chk("Autonomie réelle ≥ autonomie souhaitée", r.Aut, ">=", num(B.jours), "jours"),
      chk("Courant de charge du champ PV ≤ courant de charge max. des batteries", r.Ppv / vsys, "<=", r.IchParc, "A"),
      chk("Courant DC de l'onduleur ≤ courant de décharge max. des batteries", r.IdcOnd, "<=", r.IdisParc, "A"),
      chk("Puissance apparente requise ≤ puissance nominale de l'onduleur", r.Sreq, "<=", num(O.s), "VA"),
      chk("Puissance apparente de crête requise ≤ puissance de crête de l'onduleur", r.SpeakReq, "<=", num(O.speak), "VA"),
      chk("Circuits de câbles en alerte (intensité admissible ou chute de tension)", r.cablesAlertes, "<=", 0, "-")
    ];
    r.nbAlertes = r.checks.filter(function (c) { return !c.ok; }).length;
    return r;
  }

  var api = { defaults: defaults, compute: compute, num: num, SECTIONS: SECTIONS, IZ: IZ, CALIBRES: CALIBRES };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PV = api;
})(this);
