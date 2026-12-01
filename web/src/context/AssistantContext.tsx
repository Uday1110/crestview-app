import { createContext, useContext, useState, type ReactNode } from 'react';

interface AssistantContextValue {
  activeApplicationId: string | null;
  setActiveApplicationId: (id: string | null) => void;
}

const AssistantContext = createContext<AssistantContextValue>({
  activeApplicationId: null,
  setActiveApplicationId: () => {},
});

export function AssistantProvider({ children }: { children: ReactNode }) {
  const [activeApplicationId, setActiveApplicationId] = useState<string | null>(null);
  return (
    <AssistantContext.Provider value={{ activeApplicationId, setActiveApplicationId }}>
      {children}
    </AssistantContext.Provider>
  );
}

export function useAssistantContext(): AssistantContextValue {
  return useContext(AssistantContext);
}
