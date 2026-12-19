-- Run only on a disposable, preflighted .xlsx copy in a dedicated Excel session.
on run argv
    set copyPath to item 1 of argv
    if copyPath does not end with "/audit-copy.xlsx" then error "Expected audit-copy.xlsx"
    tell application "Microsoft Excel"
        if (count workbooks) is not 0 then error "Other workbooks open; refusing global recalculation"
        set oldSecurity to automation security
        try
            set automation security to msoAutomationSecurityForceDisable
            open workbook workbook file name copyPath update links do not update links
            if (count workbooks) is not 1 then error "Unexpected workbook count"
            set auditBook to workbook "audit-copy.xlsx"
            calculate full
            set summary to value of range "D18" of worksheet "Results - USD" of auditBook
            save auditBook
            close auditBook saving no
            set automation security to oldSecurity
            return {version, summary}
        on error msg number n
            set automation security to oldSecurity
            error msg number n
        end try
    end tell
end run
