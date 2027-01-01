import {ListItemButton, ListSubheader} from "@mui/material";
import {ExpandLess as CollapseIcon, ExpandMore as ExpandIcon} from "@mui/icons-material";
import React from "react";

const CollapsibleListSubheader: React.FunctionComponent<{
    title: string,
    collapsed: boolean,
    onToggle: () => void
}> = ({
    title,
    collapsed,
    onToggle
}): React.ReactElement => {
    const Icon = collapsed ? ExpandIcon : CollapseIcon;

    return (
        <ListSubheader
            component={ListItemButton}
            disableSticky={true}
            aria-expanded={!collapsed}
            sx={{
                background: "transparent",
                userSelect: "none",
                display: "flex",
                justifyContent: "space-between",
                paddingTop: 0,
                paddingBottom: 0
            }}
            onClick={(e: React.MouseEvent) => {
                // Anything else would close the menu
                e.stopPropagation();

                onToggle();
            }}
            onKeyDown={(e: React.KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.stopPropagation();
                }
            }}
        >
            {title}
            <Icon/>
        </ListSubheader>
    );
};

export default CollapsibleListSubheader;
