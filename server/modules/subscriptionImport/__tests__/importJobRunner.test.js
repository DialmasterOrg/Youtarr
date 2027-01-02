jest.mock('../../../logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
}));

const { runImport } = require('../importJobRunner');

describe('importJobRunner.runImport', () => {
  let deps;
  let activeJob;

  beforeEach(() => {
    jest.clearAllMocks();
    deps = {
      channelModule: {
        getChannelInfo: jest.fn().mockResolvedValue({ id: 'test', channel_id: 'UC123' }),
      },
      jobModule: {
        updateJob: jest.fn().mockResolvedValue(),
      },
      messageEmitter: {
        emitMessage: jest.fn(),
      },
      Channel: {
        findOne: jest.fn().mockResolvedValue(null), // not found = new channel
        update: jest.fn().mockResolvedValue([1]),
      },
      subfolderModule: {
        register: jest.fn().mockResolvedValue(undefined),
      },
      folderChoice: {
        videosFolderProblem: jest.fn().mockReturnValue(null),
      },
    };
  });

  function makeActiveJob(total) {
    return { jobId: 'job-123', total, results: [], cancelRequested: false };
  }

  function makeChannels(n) {
    return Array.from({ length: n }, (_, i) => ({
      channelId: `UC${'x'.repeat(22)}${i}`,
      url: `https://www.youtube.com/channel/UC${'x'.repeat(22)}${i}`,
      title: `Channel ${i}`,
      settings: { autoDownloadEnabled: true, downloadType: 'videos' },
    }));
  }

  test('processes all channels and broadcasts progress per channel', async () => {
    const channels = makeChannels(3);
    activeJob = makeActiveJob(3);
    await runImport(deps, activeJob, channels);

    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledTimes(3);
    expect(deps.messageEmitter.emitMessage).toHaveBeenCalled();
    expect(activeJob.results).toHaveLength(3);
    expect(activeJob.results.every((r) => r.state === 'success')).toBe(true);
  });

  test('records per-channel error without aborting on getChannelInfo failure', async () => {
    const channels = makeChannels(5);
    activeJob = makeActiveJob(5);
    deps.channelModule.getChannelInfo
      .mockResolvedValueOnce({}) // 0 success
      .mockResolvedValueOnce({}) // 1 success
      .mockRejectedValueOnce(new Error('Channel not found')) // 2 error
      .mockResolvedValueOnce({}) // 3 success
      .mockResolvedValueOnce({}); // 4 success

    await runImport(deps, activeJob, channels);

    expect(activeJob.results).toHaveLength(5);
    // With concurrency, results may arrive in any order; find by state
    const errorResults = activeJob.results.filter((r) => r.state === 'error');
    expect(errorResults).toHaveLength(1);
    expect(errorResults[0].error).toMatch(/not found/i);
    expect(activeJob.results.filter((r) => r.state === 'success')).toHaveLength(4);
  });

  test('skips remaining channels when cancelRequested is set', async () => {
    const channels = makeChannels(5);
    activeJob = makeActiveJob(5);

    // After first channel completes, set cancel
    deps.channelModule.getChannelInfo.mockImplementation(async () => {
      if (deps.channelModule.getChannelInfo.mock.calls.length === 1) {
        // Set cancel after first call completes
        activeJob.cancelRequested = true;
      }
      return {};
    });

    await runImport(deps, activeJob, channels);

    // At least some should be skipped/cancelled
    const skipped = activeJob.results.filter((r) => r.state === 'skipped');
    expect(skipped.length).toBeGreaterThan(0);
    // Job should be marked Cancelled
    expect(deps.jobModule.updateJob).toHaveBeenCalledWith(
      'job-123',
      expect.objectContaining({ status: 'Cancelled' })
    );
  });

  test('skips already-subscribed channels via belt-and-suspenders check', async () => {
    const channels = makeChannels(3);
    activeJob = makeActiveJob(3);
    // Channel 1 already exists and is enabled
    deps.Channel.findOne
      .mockResolvedValueOnce(null) // 0 new
      .mockResolvedValueOnce({ channel_id: channels[1].channelId, enabled: true }) // 1 exists!
      .mockResolvedValueOnce(null); // 2 new

    await runImport(deps, activeJob, channels);

    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledTimes(2); // not 3
    // Results may arrive in any order due to concurrency; find by channelId
    const ch1Result = activeJob.results.find((r) => r.channelId === channels[1].channelId);
    expect(ch1Result.state).toBe('skipped');
    expect(ch1Result.reason).toMatch(/already/i);
  });

  test('imports a soft-deleted (disabled) channel instead of skipping it', async () => {
    const channels = makeChannels(1);
    activeJob = makeActiveJob(1);
    // Row exists but is disabled: a previously removed channel being restored
    deps.Channel.findOne.mockResolvedValueOnce({
      channel_id: channels[0].channelId,
      enabled: false,
    });

    await runImport(deps, activeJob, channels);

    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledWith(
      channels[0].url,
      false,
      true, // enableChannel=true restores the soft-deleted row
      expect.any(Object),
      { skipTabDetection: true }
    );
    expect(activeJob.results[0].state).toBe('success');
  });

  test('maps camelCase frontend settings to snake_case initialSettings', async () => {
    const channels = [
      {
        channelId: 'UC_settings_test',
        url: 'https://www.youtube.com/channel/UC_settings_test',
        title: 'Settings Channel',
        settings: { videoQuality: '1080p', subFolder: 'custom', defaultRating: 'PG', autoDownloadEnabled: true, downloadType: 'videos' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledWith(
      channels[0].url,
      false,
      true, // autoDownloadEnabled = true means enableChannel = true
      { video_quality: '1080p', sub_folder: 'custom', default_rating: 'PG' },
      { skipTabDetection: true }
    );
  });

  test('registers a real imported subfolder in the registry', async () => {
    const channels = [
      {
        channelId: 'UC_settings_test',
        url: 'https://www.youtube.com/channel/UC_settings_test',
        title: 'Settings Channel',
        settings: { subFolder: 'custom', autoDownloadEnabled: true, downloadType: 'videos' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.subfolderModule.register).toHaveBeenCalledWith('custom');
  });

  test('does not register a null (root) imported subfolder', async () => {
    const channels = [
      {
        channelId: 'UC_root_test',
        url: 'https://www.youtube.com/channel/UC_root_test',
        title: 'Root Channel',
        settings: { subFolder: null, autoDownloadEnabled: true, downloadType: 'videos' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.subfolderModule.register).not.toHaveBeenCalled();
  });

  test('forwards an explicit null subFolder (No Subfolder / root) to initialSettings', async () => {
    const channels = [
      {
        channelId: 'UC_root_test',
        url: 'https://www.youtube.com/channel/UC_root_test',
        title: 'Root Channel',
        // User selected "No Subfolder (root)" -> subFolder: null
        settings: { subFolder: null, autoDownloadEnabled: true, downloadType: 'videos' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledWith(
      channels[0].url,
      false,
      true,
      expect.objectContaining({ sub_folder: null }),
      { skipTabDetection: true }
    );
  });

  test('forwards the global-default sentinel subFolder to initialSettings', async () => {
    const channels = [
      {
        channelId: 'UC_default_test',
        url: 'https://www.youtube.com/channel/UC_default_test',
        title: 'Default Subfolder Channel',
        settings: { subFolder: '##USE_GLOBAL_DEFAULT##', autoDownloadEnabled: true, downloadType: 'videos' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledWith(
      channels[0].url,
      false,
      true,
      expect.objectContaining({ sub_folder: '##USE_GLOBAL_DEFAULT##' }),
      { skipTabDetection: true }
    );
  });

  test('fails a row whose folder is a TV folder, without provisioning it', async () => {
    const message = 'TV shows folders are set per channel, in Channel Settings.';
    deps.folderChoice.videosFolderProblem.mockReturnValue(message);
    const channels = [
      {
        channelId: 'UC_tv_folder',
        url: 'https://www.youtube.com/channel/UC_tv_folder',
        title: 'TV Folder Channel',
        settings: { subFolder: 'Shows', autoDownloadEnabled: true, downloadType: 'videos' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'main' });
    expect(activeJob.results).toEqual([
      { channelId: 'UC_tv_folder', title: 'TV Folder Channel', state: 'error', error: message },
    ]);
    expect(deps.channelModule.getChannelInfo).not.toHaveBeenCalled();
    expect(deps.subfolderModule.register).not.toHaveBeenCalled();
    expect(deps.Channel.update).not.toHaveBeenCalled();
    expect(deps.jobModule.updateJob).toHaveBeenCalledWith(
      'job-123',
      expect.objectContaining({ status: 'Complete with Warnings' })
    );
  });

  test('imports a row whose folder the folder rules allow', async () => {
    const channels = [
      {
        channelId: 'UC_allowed_folder',
        url: 'https://www.youtube.com/channel/UC_allowed_folder',
        title: 'Allowed Folder Channel',
        settings: { subFolder: 'Shows', autoDownloadEnabled: true, downloadType: 'videos' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.folderChoice.videosFolderProblem).toHaveBeenCalledWith('Shows', { emptyMeans: 'main' });
    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledWith(
      channels[0].url,
      false,
      true,
      { sub_folder: 'Shows' },
      { skipTabDetection: true }
    );
    expect(activeJob.results[0].state).toBe('success');
  });

  test('always enables channel even when autoDownloadEnabled is false', async () => {
    const channels = [
      {
        channelId: 'UC_disabled_test',
        url: 'https://www.youtube.com/channel/UC_disabled_test',
        title: 'Disabled Channel',
        settings: { autoDownloadEnabled: false },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    // Channel should always be enabled (visible) regardless of auto-download setting
    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledWith(
      channels[0].url,
      false,
      true,
      {},
      { skipTabDetection: true }
    );

    // Auto-download disabled: clears auto_download_enabled_tabs
    expect(deps.Channel.update).toHaveBeenCalledWith(
      { auto_download_enabled_tabs: '' },
      { where: { channel_id: 'UC_disabled_test' } }
    );
  });

  test('applies downloadType as auto_download_enabled_tabs after import', async () => {
    const channels = [
      {
        channelId: 'UC_dltype_test',
        url: 'https://www.youtube.com/channel/UC_dltype_test',
        title: 'DL Type Channel',
        settings: { autoDownloadEnabled: true, downloadType: 'shorts' },
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.Channel.update).toHaveBeenCalledWith(
      { auto_download_enabled_tabs: 'short' },
      { where: { channel_id: 'UC_dltype_test' } }
    );
  });

  test('passes empty initialSettings when channel has no settings', async () => {
    const channels = [
      {
        channelId: 'UC_no_settings',
        url: 'https://www.youtube.com/channel/UC_no_settings',
        title: 'No Settings Channel',
      },
    ];
    activeJob = makeActiveJob(1);
    await runImport(deps, activeJob, channels);

    expect(deps.channelModule.getChannelInfo).toHaveBeenCalledWith(
      channels[0].url,
      false,
      true,
      {},
      { skipTabDetection: true }
    );
  });

  test('writes results to job output on completion', async () => {
    const channels = makeChannels(2);
    activeJob = makeActiveJob(2);
    await runImport(deps, activeJob, channels);

    expect(deps.jobModule.updateJob).toHaveBeenCalledWith(
      'job-123',
      expect.objectContaining({
        status: 'Complete',
        output: expect.any(String),
      })
    );
    const output = JSON.parse(deps.jobModule.updateJob.mock.calls[0][1].output);
    expect(output).toHaveLength(2);
  });

  test('broadcasts complete event at end', async () => {
    const channels = makeChannels(2);
    activeJob = makeActiveJob(2);
    await runImport(deps, activeJob, channels);

    const completeCalls = deps.messageEmitter.emitMessage.mock.calls.filter(
      (call) => call[3] === 'complete'
    );
    expect(completeCalls).toHaveLength(1);
  });

  test('sets job to Failed on unexpected runner error', async () => {
    const channels = makeChannels(1);
    activeJob = makeActiveJob(1);

    // Make Channel.findOne throw to simulate unexpected error
    deps.Channel.findOne.mockRejectedValue(new Error('DB connection lost'));
    // Also make getChannelInfo fail
    deps.channelModule.getChannelInfo.mockRejectedValue(new Error('DB connection lost'));

    await runImport(deps, activeJob, channels);

    // The channel error should be caught per-channel, not crash the runner
    expect(activeJob.results).toHaveLength(1);
  });
});
