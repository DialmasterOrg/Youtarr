import React from 'react';
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from '../../ui';

export interface ServerTab {
  key: string;
  /** The tab's name: the server's, with its state where there is one */
  label: string;
  content: React.ReactNode;
}

/** One media server's content per tab, from two servers on; one server's content alone, without a tab. */
export function ServerTabs({ tabs, label }: { tabs: ServerTab[]; label: string }) {
  if (tabs.length === 0) return null;
  if (tabs.length === 1) return <>{tabs[0].content}</>;
  return (
    <TabsRoot defaultValue={tabs[0].key} className="min-w-0">
      {/* Wraps on a phone instead of running past the dialog. */}
      <TabsList aria-label={label} className="flex-wrap">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.key} value={tab.key} className="px-3 py-2 text-left max-md:min-h-[44px]">{tab.label}</TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab) => (
        <TabsContent key={tab.key} value={tab.key} className="mt-3">{tab.content}</TabsContent>
      ))}
    </TabsRoot>
  );
}
