import assert from 'node:assert/strict';
import test from 'node:test';
import {cleaningLandingOrigin} from '../functions/lib/cleaning-landing-origin.mjs';
test('cleaning origin uses the exact official landing independently of campaign parameters',()=>{
 assert.equal(cleaningLandingOrigin('https://guiadoproprietario.pt/servicos-limpeza/plataforma/?utm_campaign=x&gp_test=private'),'landing-limpeza-plataforma');
 assert.equal(cleaningLandingOrigin('https://guiadoproprietario.pt/servicos-limpeza/mais-tempo/'),'landing-limpeza-mais-tempo');
 for(const url of ['invalid',null,'https://other.example/servicos-limpeza/mais-tempo/','https://guiadoproprietario.pt/servicos-limpeza/','https://guiadoproprietario.pt/servicos-limpeza/plataforma/extra/']) assert.equal(cleaningLandingOrigin(url),'landing-servicos-limpeza');
});
