import {
    Box,
    Button,
    Checkbox,
    Divider,
    FormControlLabel,
    Grid2,
    IconButton,
    InputAdornment,
    LinearProgress,
    Skeleton,
    Slider,
    TextField,
    Typography,
} from "@mui/material";
import {
    ContentCopy as CopyIcon,
    LinkOff as ForgetKeyIcon,
    Mic as VoiceAssistantIcon,
    MicOff as NotListeningIcon,
    VolumeUp as SpeakerIcon
} from "@mui/icons-material";
import React from "react";
import {
    useVoiceAssistantConfigurationMutation,
    useVoiceAssistantConfigurationQuery,
    useVoiceAssistantForgetEncryptionKeyMutation,
    useVoiceAssistantSpeakerTestMutation,
    useVoiceAssistantStatusQuery,
    VoiceAssistantStatus
} from "../../api";
import ConfirmationDialog from "../../components/ConfirmationDialog";
import DetailPageHeaderRow from "../../components/DetailPageHeaderRow";
import InfoBox from "../../components/InfoBox";
import PaperContainer from "../../components/PaperContainer";

const STATUS_REFETCH_INTERVAL = 1_000;
const CONFIGURATION_REFETCH_INTERVAL = 5_000;
const MIN_LEVEL = -80;
const MAX_LEVEL = 0;

const getStatusText = (status: VoiceAssistantStatus): string => {
    if (!status.supported) {
        return "This robot has no microphones that can be used";
    }
    if (!status.running) {
        return "Voice assistant disabled";
    }
    if (status.microphoneMuted) {
        return "The microphones are muted in Home Assistant";
    }
    if (status.suspended) {
        return "Not listening, as the robot is currently moving";
    }
    if (!status.connected) {
        return "Waiting for Home Assistant";
    }

    switch (status.phase) {
        case "listening":
            return "Listening";
        case "processing":
            return "Thinking";
        case "replying":
        case "announcing":
            return "Speaking";
        case "ringing":
            return "A timer is done";
        default:
            return "Waiting for the wake word";
    }
};

const VoiceAssistantStatusComponent: React.FunctionComponent<{
    status: VoiceAssistantStatus
}> = ({
    status
}) => {
    const isListening = status.recording === true;
    const level = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, status.microphoneLevel ?? MIN_LEVEL));

    return (
        <Grid2 container alignItems="center" direction="column" style={{paddingBottom: "1rem"}}>
            <Grid2 style={{marginTop: "1rem"}}>
                {
                    isListening ?
                        <VoiceAssistantIcon sx={{fontSize: "4rem"}}/> :
                        <NotListeningIcon sx={{fontSize: "4rem"}}/>
                }
            </Grid2>
            <Typography variant="h5" sx={{textAlign: "center"}}>
                {getStatusText(status)}
            </Typography>
            {
                status.running &&
                <Box sx={{width: "100%", maxWidth: "24rem", marginTop: "1rem"}}>
                    <LinearProgress
                        variant="determinate"
                        value={(level - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL) * 100}
                        aria-label="Microphone level"
                    />
                    <Typography variant="body2" sx={{marginTop: "0.5rem", textAlign: "center"}}>
                        <span>Microphone level</span>{`: ${isListening ? level : "-"} dB`}
                    </Typography>
                    <Typography variant="body2" sx={{textAlign: "center"}}>
                        <span>Wake words</span>{`: ${status.activeWakeWords?.join(", ") || "-"}`}
                    </Typography>
                    {
                        status.lastWakeWord &&
                        <Typography variant="body2" sx={{textAlign: "center"}}>
                            <span>Last detected</span>
                            {`: ${status.lastWakeWord.wakeWord}, ${new Date(status.lastWakeWord.timestamp).toLocaleString()}`}
                        </Typography>
                    }
                </Box>
            }
        </Grid2>
    );
};

const VoiceAssistant = (): React.ReactElement => {
    const {
        data: status,
        isPending: statusPending,
        isError: statusError,
    } = useVoiceAssistantStatusQuery(STATUS_REFETCH_INTERVAL);

    const {
        data: configuration,
        isPending: configurationPending,
        isError: configurationError,
    } = useVoiceAssistantConfigurationQuery(CONFIGURATION_REFETCH_INTERVAL);

    const {mutate: updateConfiguration, isPending: configurationUpdating} = useVoiceAssistantConfigurationMutation();
    const {mutate: testSpeaker, isPending: speakerTesting} = useVoiceAssistantSpeakerTestMutation();
    const {mutate: forgetEncryptionKey, isPending: encryptionKeyForgetting} = useVoiceAssistantForgetEncryptionKeyMutation();

    const [enabled, setEnabled] = React.useState(false);
    const [microphoneGain, setMicrophoneGain] = React.useState(0);
    const [wakeSound, setWakeSound] = React.useState(false);
    const [listenWhileCleaning, setListenWhileCleaning] = React.useState(false);

    const [configurationModified, setConfigurationModified] = React.useState<boolean>(false);

    const [forgetKeyDialogOpen, setForgetKeyDialogOpen] = React.useState<boolean>(false);

    const keyInputRef = React.useRef<HTMLInputElement>(null);

    React.useEffect(() => {
        if (configuration) {
            setEnabled(configuration.enabled);
            setMicrophoneGain(configuration.microphoneGain);
            setWakeSound(configuration.wakeSound);
            setListenWhileCleaning(configuration.listenWhileCleaning);
        }
    }, [configuration]);

    if (statusPending || configurationPending) {
        return (
            <Skeleton height={"8rem"}/>
        );
    }

    if (statusError || configurationError || !status || !configuration) {
        return <Typography color="error">Error loading the voice assistant configuration</Typography>;
    }

    return (
        <>
            <VoiceAssistantStatusComponent status={status}/>
            <Divider sx={{mt: 1}} style={{marginBottom: "1rem"}}/>

            <FormControlLabel
                control={
                    <Checkbox
                        checked={enabled}
                        disabled={!status.supported}
                        onChange={e => {
                            setEnabled(e.target.checked);
                            setConfigurationModified(true);
                        }}
                    />
                }
                label="Voice assistant enabled"
                sx={{display: "flex"}}
            />
            <FormControlLabel
                control={
                    <Checkbox
                        checked={wakeSound}
                        disabled={!enabled}
                        onChange={e => {
                            setWakeSound(e.target.checked);
                            setConfigurationModified(true);
                        }}
                    />
                }
                label="Play a sound when the wake word was detected"
                sx={{display: "flex"}}
            />
            <FormControlLabel
                control={
                    <Checkbox
                        checked={listenWhileCleaning}
                        disabled={!enabled}
                        onChange={e => {
                            setListenWhileCleaning(e.target.checked);
                            setConfigurationModified(true);
                        }}
                    />
                }
                label="Also listen while the robot is moving"
                sx={{display: "flex", mb: 2}}
            />

            <Box sx={{maxWidth: "24rem", mb: 2}}>
                <Typography id="voice-assistant-gain" gutterBottom>
                    Microphone gain
                </Typography>
                <Slider
                    aria-labelledby="voice-assistant-gain"
                    value={microphoneGain}
                    disabled={!enabled}
                    min={0}
                    max={40}
                    step={2}
                    valueLabelDisplay="auto"
                    valueLabelFormat={value => {
                        return `+${value} dB`;
                    }}
                    onChange={(_, value) => {
                        setMicrophoneGain(value as number);
                        setConfigurationModified(true);
                    }}
                />
            </Box>

            {
                configuration.encryptionKey !== "" &&
                <TextField
                    style={{width: "100%"}}
                    label="Encryption key for Home Assistant"
                    value={configuration.encryptionKey}
                    variant="standard"
                    inputRef={keyInputRef}
                    onFocus={e => {
                        e.target.select();
                    }}
                    slotProps={{
                        input: {
                            readOnly: true,
                            endAdornment: (
                                <InputAdornment position="end">
                                    <IconButton
                                        title="Copy"
                                        onClick={() => {
                                            // The clipboard API doesn't exist without https
                                            keyInputRef.current?.select();
                                            document.execCommand("copy");
                                        }}
                                    >
                                        <CopyIcon/>
                                    </IconButton>
                                    <IconButton
                                        title="Forget encryption key"
                                        loading={encryptionKeyForgetting}
                                        onClick={() => {
                                            setForgetKeyDialogOpen(true);
                                        }}
                                    >
                                        <ForgetKeyIcon/>
                                    </IconButton>
                                </InputAdornment>
                            )
                        }
                    }}
                />
            }
            {
                configuration.encryptionKey === "" && configuration.enabled &&
                <Typography>
                    Home Assistant sets the encryption key by itself the first time it connects.
                </Typography>
            }
            <ConfirmationDialog
                title="Forget encryption key?"
                text="The next Home Assistant that connects sets a new one. If this robot was already added there, you have to confirm in Home Assistant that it should be connected again."
                open={forgetKeyDialogOpen}
                onClose={() => {
                    setForgetKeyDialogOpen(false);
                }}
                onAccept={() => {
                    forgetEncryptionKey();
                }}
            />

            <InfoBox
                boxShadow={5}
                style={{
                    marginTop: "2rem",
                    marginBottom: "2rem"
                }}
            >
                <Typography color="info">
                    The robot shows up in Home Assistant as an ESPHome device. If it is not discovered, add the ESPHome
                    integration using the IP address of the robot and port 6053.
                </Typography>
                <Typography color="info" sx={{mt: 1}}>
                    The wake words, the assistant, the volume and a switch to mute the microphones can be found on the
                    page of that device.
                </Typography>
                <Typography color="info" sx={{mt: 1}}>
                    The wake word is detected on the robot itself. Nothing that is recorded is sent to Home Assistant
                    before that. The microphones are off as long as this is disabled.
                </Typography>
            </InfoBox>

            <Divider sx={{mt: 1}} style={{marginBottom: "1rem"}}/>
            <Grid2 container spacing={1}>
                <Grid2>
                    <Button
                        loading={speakerTesting}
                        color="primary"
                        variant="outlined"
                        startIcon={<SpeakerIcon/>}
                        disabled={!status.running}
                        onClick={() => {
                            testSpeaker();
                        }}
                    >
                        Test speaker
                    </Button>
                </Grid2>
                <Grid2 style={{marginLeft: "auto"}}>
                    <Button
                        loading={configurationUpdating}
                        color="primary"
                        variant="outlined"
                        disabled={!configurationModified}
                        onClick={() => {
                            updateConfiguration({
                                enabled: enabled,
                                microphoneGain: microphoneGain,
                                wakeSound: wakeSound,
                                listenWhileCleaning: listenWhileCleaning
                            });
                            setConfigurationModified(false);
                        }}
                    >
                        Save configuration
                    </Button>
                </Grid2>
            </Grid2>
        </>
    );
};

const VoiceAssistantPage = (): React.ReactElement => {
    const {
        isFetching: statusFetching,
        refetch: refetchStatus
    } = useVoiceAssistantStatusQuery();

    return (
        <PaperContainer>
            <Grid2 container direction="row">
                <Box style={{width: "100%"}}>
                    <DetailPageHeaderRow
                        title="Voice Assistant"
                        icon={<VoiceAssistantIcon/>}
                        onRefreshClick={() => {
                            refetchStatus().catch(() => {
                                /* intentional */
                            });
                        }}
                        isRefreshing={statusFetching}
                    />

                    <VoiceAssistant/>
                </Box>
            </Grid2>
        </PaperContainer>
    );
};

export default VoiceAssistantPage;
