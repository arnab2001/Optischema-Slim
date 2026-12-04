/** Measured by the backend from pg_stat_statements, which reports every row's database and role
 *  even when the connected role cannot read its SQL. */
export interface Visibility {
  database: string;
  role: string;
  /** Share of the server's statement time spent in the connected database. */
  here_share: number;
  /** Share of this database's time run by roles whose SQL is hidden from this connection. */
  hidden_share: number;
  hidden_roles: string[];
  significant: boolean;
  grant_sql: string | null;
  elsewhere: { database: string; share: number; visible_share: number } | null;
}

export const coverageGap = (v?: Visibility | null) => !!v && (!!v.elsewhere || v.significant);
