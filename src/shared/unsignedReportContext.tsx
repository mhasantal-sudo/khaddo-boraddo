import React, { createContext, useContext } from 'react';

export const UnsignedReportContext = createContext<boolean>(false);

export function useUnsignedReport(explicitProp?: boolean): boolean {
  const ctx = useContext(UnsignedReportContext);
  return Boolean(explicitProp || ctx);
}
