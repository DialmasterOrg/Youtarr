// Control markers passed from the per-video yt-dlp --exec post-processor
// (a separate Node process) to the parent via the yt-dlp stdout stream.
// YtdlpOutputRouter watches for these lines; they are not yt-dlp output.
const VIDEO_PERSISTED_MARKER = '[Youtarr:videoPersisted] ';
// The post-processor refused to move a finished video because its destination
// folder looks unmounted (libraryRootCheck); followed by the YouTube id.
const DESTINATION_UNAVAILABLE_MARKER = '[Youtarr:destinationUnavailable] ';

module.exports = { VIDEO_PERSISTED_MARKER, DESTINATION_UNAVAILABLE_MARKER };
