import React from 'react';

/**
 * A translated sentence with elements in it: the {placeholders} that t()
 * left unfilled become the given nodes, wherever the language puts them.
 *
 *   rich(t('explore.searchHint'), { a: <span lang="en">fire dog</span>, … })
 */
export const rich = (text: string, nodes: Record<string, React.ReactNode>): React.ReactNode[] =>
  text.split(/(\{\w+\})/).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    const node = name !== undefined && name in nodes ? nodes[name] : part;
    return <React.Fragment key={i}>{node}</React.Fragment>;
  });
