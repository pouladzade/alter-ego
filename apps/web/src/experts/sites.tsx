import { createContext, useContext } from 'react';

/** The websites of the expert on this page: the only ones a link may open. */
export const SitesContext = createContext<readonly string[]>([]);

export function useSites(): readonly string[] {
  return useContext(SitesContext);
}
