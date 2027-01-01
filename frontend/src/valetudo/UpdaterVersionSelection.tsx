import {
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    List,
    ListItemButton,
    ListItemText,
    Skeleton,
    Typography
} from "@mui/material";
import React from "react";
import {useUpdaterCommandMutation, useUpdaterReleasesQuery, useValetudoVersionQuery} from "../api";

const VersionList: React.FunctionComponent<{
    selectedVersion: string | undefined,
    onSelect: (version: string) => void
}> = ({
    selectedVersion,
    onSelect
}): React.ReactElement => {
    const {data: releases, isPending, isError} = useUpdaterReleasesQuery();
    const {data: currentVersion} = useValetudoVersionQuery();

    if (isPending) {
        return <Skeleton height={"8rem"}/>;
    }

    if (isError) {
        return <Typography color="error">Error loading the available versions</Typography>;
    }

    if (releases.length === 0) {
        return <Typography>There are no versions to choose from in this update channel</Typography>;
    }

    return (
        <List dense>
            {releases.map(release => {
                const isInstalled = release.version === currentVersion?.release;

                return (
                    <ListItemButton
                        key={release.version}
                        selected={release.version === selectedVersion}
                        disabled={isInstalled}
                        onClick={() => {
                            onSelect(release.version);
                        }}
                    >
                        <ListItemText
                            primary={release.version}
                            secondary={
                                <>
                                    {new Date(release.releaseTimestamp).toLocaleString()}
                                    {isInstalled && <> – <span>Installed</span></>}
                                </>
                            }
                        />
                    </ListItemButton>
                );
            })}
        </List>
    );
};

const UpdaterVersionSelection: React.FunctionComponent<{
    busyState: boolean
}> = ({
    busyState
}): React.ReactElement => {
    const [dialogOpen, setDialogOpen] = React.useState(false);
    const [selectedVersion, setSelectedVersion] = React.useState<string | undefined>(undefined);
    const {mutate: sendCommand, isPending: commandExecuting} = useUpdaterCommandMutation();

    return (
        <>
            <Button
                loading={commandExecuting}
                disabled={busyState}
                onClick={() => {
                    setSelectedVersion(undefined);
                    setDialogOpen(true);
                }}
                sx={{mt: 1, mb: 1, mr: 1}}
            >
                Select version
            </Button>
            <Dialog
                open={dialogOpen}
                onClose={() => {
                    setDialogOpen(false);
                }}
                fullWidth
                maxWidth="xs"
            >
                <DialogTitle>Select version</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        Older versions don&apos;t know the settings of newer features. These settings are lost when installing them.
                    </DialogContentText>
                    <VersionList
                        selectedVersion={selectedVersion}
                        onSelect={setSelectedVersion}
                    />
                </DialogContent>
                <DialogActions>
                    <Button
                        onClick={() => {
                            setDialogOpen(false);
                        }}
                    >
                        Cancel
                    </Button>
                    <Button
                        disabled={selectedVersion === undefined}
                        onClick={() => {
                            setDialogOpen(false);
                            sendCommand({action: "check", version: selectedVersion});
                        }}
                    >
                        Continue
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};

export default UpdaterVersionSelection;
