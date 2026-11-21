import type { FeatureDef } from '@scrolldetox/core';

/** Instagram's toggles. The popup is generated from this list. */
export const FEATURES: FeatureDef[] = [
  { key: 'followingFeed', group: 'Feed', default: true, label: 'Following only', hint: 'Newest posts from people you follow' },
  { key: 'hideSuggested', group: 'Feed', default: true, label: 'Hide suggested posts', hint: 'No posts from accounts you don’t follow' },
  { key: 'hideAds', group: 'Feed', default: true, label: 'Hide ads', hint: 'Remove sponsored posts' },
  { key: 'hideFeedVideos', group: 'Feed', default: false, label: 'Hide videos in feed', hint: 'Photos only' },
  {
    key: 'hideStories',
    group: 'Feed',
    default: false,
    label: 'Hide stories',
    hint: 'Remove the stories bar',
    unavailableWhen: 'followingFeed',
    offHint: 'Instagram’s Following feed has no stories',
  },
  { key: 'hideReels', group: 'Endless scrolling', default: true, label: 'Block Reels', hint: 'Hide the Reels tab and the endless viewer' },
  {
    key: 'allowSingleReels',
    group: 'Endless scrolling',
    default: true,
    label: 'Allow reels friends send',
    hint: 'Open one reel at a time, no swiping',
    dependsOn: 'hideReels',
  },
  { key: 'hideExplore', group: 'Endless scrolling', default: true, label: 'Hide Explore', hint: 'Search still works' },
];
