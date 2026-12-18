// Único lugar do front que lê import.meta.env (G5).
// Sem VITE_API_URL o front chama a API pelo mesmo endereço em que foi servido (/api),
// e o Vite encaminha para a API da própria cópia (veja web/vite.config.ts).
export const API_URL: string = import.meta.env.VITE_API_URL || ''
