// Settings that the app text and the database must agree on.

/**
 * Years without using the app after which an account (email, postcode, club name) is deleted
 * automatically; fishing data is kept only in anonymous form. Placeholder until the data
 * protection officer decides. Must match RETENTION_YEARS on the server
 * (deploy/.env.example).
 */
export const RETENTION_YEARS = 3;
