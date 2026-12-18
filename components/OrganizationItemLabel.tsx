import React from 'react';
import { tagChipProps } from '../lib/tagColor';

/** The leading part of a tag or collection row: a colored tag chip, or a mark and the name. */
export function OrganizationItemLabel({
  name,
  color,
  mark,
}: {
  name: string;
  color: string | null;
  mark: string;
}) {
  if (color) {
    return (
      <span className="min-w-0 flex-1">
        <span className="tag-chip" data-slot="badge" {...tagChipProps(color)}>
          {name}
        </span>
      </span>
    );
  }
  return (
    <>
      <span aria-hidden="true" className="organization-mark">
        {mark}
      </span>
      <span className="min-w-0 flex-1 whitespace-normal wrap-anywhere">{name}</span>
    </>
  );
}
