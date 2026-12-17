const P = (d: string) => (props: { size?: number }) => (
  <svg width={props.size ?? 24} height={props.size ?? 24} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={d} />
  </svg>
);
export const PlayIcon = P('M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z');
export const PauseIcon = P('M7 4h3.5v16H7zM13.5 4H17v16h-3.5z');
export const NextIcon = P('M6 5.5v13l9-6.5-9-6.5ZM16.5 5h2.5v14h-2.5z');
export const PrevIcon = P('M18 5.5v13l-9-6.5 9-6.5ZM5 5h2.5v14H5z');
export const DevicesIcon = P('M4 5h11a1 1 0 0 1 1 1v8H3V6a1 1 0 0 1 1-1Zm-2 10h15v2H2zM18 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Zm1.5 9.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z');
export const SearchIcon = P('M10.5 3a7.5 7.5 0 0 1 5.96 12.06l4.24 4.23-1.42 1.42-4.23-4.24A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z');
export const LibraryIcon = P('M4 3h2v18H4zM9 3h2v18H9zM14.2 3.6l1.9-.6 5.4 17.2-1.9.6z');
export const GearIcon = P('M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-1.7-1L15 3.4h-4L10.7 6a7.5 7.5 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 1.7 1l.3 2.6h4l.3-2.6a7.5 7.5 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6ZM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z');
export const VolumeIcon = P('M3 9v6h4l5 4V5L7 9H3Zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4ZM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z');
export const ShareIcon = P('M12 2.6 7.3 7.3l1.4 1.4L11 6.4V15h2V6.4l2.3 2.3 1.4-1.4L12 2.6ZM5 10v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10h-2v9H7v-9H5Z');
export const HeartIcon = P('M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2 0 3.6 1.1 4.3 2.6h2c.7-1.5 2.3-2.6 4.3-2.6 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21Z');
export const HeartOutlineIcon = P('M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2 0 3.6 1.1 4.3 2.6h2c.7-1.5 2.3-2.6 4.3-2.6 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21Zm0-2.4c2.2-1.5 6.1-4.6 7.7-7.7 1-2.2-.4-4.4-2.4-4.4-1.5 0-2.6.9-3 2.1l-.2.5h-4.2l-.2-.5c-.4-1.2-1.5-2.1-3-2.1-2 0-3.4 2.2-2.4 4.4 1.6 3.1 5.5 6.2 7.7 7.7Z');
export const PlusIcon = P('M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z');
export const ShuffleIcon = P('M16 4h4v4l-1.5-1.5-3.8 3.8-1.4-1.4 3.8-3.8L16 4ZM4 5.4 5.4 4l14.6 14.6V16h2v6h-6v-2h2.6L4 5.4ZM9.3 13.3l1.4 1.4L5.4 20 4 18.6l5.3-5.3Z');
export const SparkIcon = P('M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7L12 2Zm7 13 1 2.6 2.6 1-2.6 1L19 22l-1-2.4-2.6-1 2.6-1L19 15Z');
export const QueueIcon = P('M3 5h14v2H3zM3 9h14v2H3zM3 13h9v2H3zM16 13v8l6-4z');
export const MoreIcon = P('M5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z');
export const HomeIcon = P('M12 3 3 10.2V21h6.5v-6h5v6H21V10.2L12 3Zm0 2.5 7 5.6V19h-2.5v-6h-9v6H5v-7.9l7-5.6Z');
export const HomeFillIcon = P('M12 3 3 10.2V21h6.5v-6h5v6H21V10.2L12 3Z');
export const BackIcon = P('M15.4 4.6 14 3.2 5.2 12l8.8 8.8 1.4-1.4L8 12l7.4-7.4Z');
export const ChevronDownIcon = P('M12 15.6 4.6 8.2 6 6.8l6 6 6-6 1.4 1.4L12 15.6Z');
export const RepeatIcon = P('M7 7h10v3l4-4-4-4v3H5v6h2V7Zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4Z');
export const RadioIcon = P('M3.2 7.6 17.8 2l.7 1.9L8.6 7.7H20a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.7a1 1 0 0 1 .2-1.1ZM8 11a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm8 1v2h3v-2h-3Zm0 4v2h3v-2h-3Z');
export const ExpandIcon = P('M4 4h7v2H7.4l4.3 4.3-1.4 1.4L6 7.4V11H4V4Zm16 16h-7v-2h3.6l-4.3-4.3 1.4-1.4 4.3 4.3V13h2v7Z');
export const ImportIcon = P('M11 3h2v9.6l3.3-3.3 1.4 1.4L12 16.4l-5.7-5.7 1.4-1.4 3.3 3.3V3ZM4 15h2v4h12v-4h2v6H4v-6Z');
export const FriendsIcon = P('M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm7.5 1a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM9 13c3.9 0 7 1.8 7 4.5V20H2v-2.5C2 14.8 5.1 13 9 13Zm0 2c-2.9 0-5 1.2-5 2.5v.5h10v-.5C14 16.2 11.9 15 9 15Zm8.3-1.4c2.7.3 4.7 1.7 4.7 3.6V20h-4v-2.5c0-1.5-.3-2.7-.7-3.9Z');
/** Mini reproductor: ventana pequeña encima de todo */
export const MiniPlayerIcon = P('M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1 2v10h16V7H4Zm8 4h7v5h-7v-5Z');
/** Menú de canción */
export const PlayNextIcon = P('M3 5h12v2H3zM3 9h12v2H3zM3 13h7v2H3zM17 10v4.2l-2.6-2.6-1.4 1.4 5 5 5-5-1.4-1.4-2.6 2.6V10z');
export const ArtistIcon = P('M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm0 8c4.4 0 8 2.2 8 5v3H4v-3c0-2.8 3.6-5 8-5Zm0 2c-3.4 0-6 1.6-6 3v1h12v-1c0-1.4-2.6-3-6-3Z');
export const AlbumIcon = P('M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z');
export const ExternalIcon = P('M14 3h7v7h-2V6.4l-8.3 8.3-1.4-1.4L17.6 5H14V3ZM5 5h6v2H6v11h11v-5h2v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z');
export const RemoveIcon = P('M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z');
export const ChevronRightIcon = P('M8.6 4.6 10 3.2l8.8 8.8-8.8 8.8-1.4-1.4L16 12 8.6 4.6Z');
export const HeartBrokenIcon = P('M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c1.7 0 3.1.8 4 1.9l-1.2 4.1 3 1.5-1.5 4 3.5-5-3-1.5 1.1-3.2c.8-1.1 2.1-1.8 3.7-1.8 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21Z');
