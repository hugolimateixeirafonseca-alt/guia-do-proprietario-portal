import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://guiadoproprietario.pt",
  output: "static",
  trailingSlash: "always",
  integrations: [mdx(), sitemap({
    filter: (page) => !new URL(page).pathname.startsWith("/analise-fatura-energia/") && !["/servicos-limpeza/plataforma/", "/servicos-limpeza/mais-tempo/", "/servicos-limpeza/pedido-direto/"].includes(new URL(page).pathname) && ![
      "https://guiadoproprietario.pt/quanto-me-sobra-se-vender/",
      "https://guiadoproprietario.pt/servicos-limpeza/",
      "https://guiadoproprietario.pt/seguro-vida-credito-habitacao/",
      "https://guiadoproprietario.pt/seguro-vida-simulacao/",
      "https://guiadoproprietario.pt/seguro-vida-diagnostico/",
      "https://guiadoproprietario.pt/janelas-diagnostico/",
      "https://guiadoproprietario.pt/campanha-janelas/",
      "https://guiadoproprietario.pt/campanha-casa-de-banho/",
      "https://guiadoproprietario.pt/campanha-janelas-cinema/",
      "https://guiadoproprietario.pt/campanha-janelas-pvc/",
      "https://guiadoproprietario.pt/kit-trocar-janelas/",
      "https://guiadoproprietario.pt/pdf-casa-de-banho/",
      "https://guiadoproprietario.pt/pdf-casa-de-banho/obrigado/",
      "https://guiadoproprietario.pt/kit-trocar-janelas/obrigado/",
      "https://guiadoproprietario.pt/kit-estudante/obrigado/"
    ].includes(page)
  })],
  markdown: { shikiConfig: { theme: "github-light" } }
});
