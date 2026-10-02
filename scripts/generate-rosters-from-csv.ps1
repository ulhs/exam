[CmdletBinding()]
param(
    [string]$CsvPath = (Join-Path $env:USERPROFILE 'Downloads\students_rows (3).csv'),
    [string]$OutputRoot = (Join-Path $PSScriptRoot '..\private-json'),
    [string]$LegacyRosterRoot = '',
    [switch]$Force,
    [switch]$PrepareIdMigration
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$csvFullPath = [System.IO.Path]::GetFullPath($CsvPath)
$outputFullPath = [System.IO.Path]::GetFullPath($OutputRoot)
$legacyRootFullPath = if ([string]::IsNullOrWhiteSpace($LegacyRosterRoot)) {
    $outputFullPath
} else {
    [System.IO.Path]::GetFullPath($LegacyRosterRoot)
}
if (-not (Test-Path -LiteralPath $csvFullPath -PathType Leaf)) {
    throw "CSV file not found: $csvFullPath"
}

$classes = @(
    @{ Grade = '7'; Section = '7-Balunto'; Slug = 'balunto' },
    @{ Grade = '7'; Section = '7-Salazar'; Slug = 'salazar' },
    @{ Grade = '8'; Section = '8-Cuachon'; Slug = 'cuachon' },
    @{ Grade = '8'; Section = '8-Diama'; Slug = 'diama' },
    @{ Grade = '9'; Section = '9-Aguas'; Slug = 'aguas' },
    @{ Grade = '9'; Section = '9-Laogan'; Slug = 'laogan' },
    @{ Grade = '10'; Section = '10-Capili'; Slug = 'capili' },
    @{ Grade = '11'; Section = '11-Academics'; Slug = 'academics' },
    @{ Grade = '11'; Section = '11-TechPro'; Slug = 'techpro' },
    @{ Grade = '12'; Section = '12-HUMSS'; Slug = 'humss' },
    @{ Grade = '12'; Section = '12-FCS'; Slug = 'fcs' },
    @{ Grade = '12'; Section = '12-CSS'; Slug = 'css' }
)

$sectionMap = @{}
$recordsByClass = @{}
$idsByClass = @{}
$namesByClass = @{}
$allStudentIds = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
foreach ($class in $classes) {
    $sectionMap[$class.Section] = $class
    $key = "$($class.Grade)|$($class.Slug)"
    $recordsByClass[$key] = [System.Collections.Generic.List[object]]::new()
    $idsByClass[$key] = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    $namesByClass[$key] = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
}

$rows = @(Import-Csv -LiteralPath $csvFullPath -Encoding UTF8)
if ($rows.Count -eq 0) {
    throw 'The CSV contains no student rows.'
}

$requiredColumns = @('full_name', 'section', 'grade_level', 'student_id_number')
$headers = @($rows[0].PSObject.Properties.Name)
$missingColumns = @($requiredColumns | Where-Object { $_ -notin $headers })
if ($missingColumns.Count -gt 0) {
    throw "CSV is missing required columns: $($missingColumns -join ', ')"
}

foreach ($row in $rows) {
    $displayName = [string]$row.full_name
    $studentId = [string]$row.student_id_number
    $grade = ([string]$row.grade_level).Trim()
    $section = ([string]$row.section).Trim()

    if ([string]::IsNullOrWhiteSpace($displayName) -or [string]::IsNullOrWhiteSpace($studentId) -or
        [string]::IsNullOrWhiteSpace($grade) -or [string]::IsNullOrWhiteSpace($section)) {
        throw 'A CSV row is missing a name, student ID, grade, or section.'
    }
    if (-not $sectionMap.ContainsKey($section) -or $sectionMap[$section].Grade -ne $grade) {
        throw "Unexpected grade/section value in CSV: $grade / $section"
    }

    $displayName = $displayName.Trim()
    $studentId = $studentId.Trim()
    $class = $sectionMap[$section]
    $key = "$grade|$($class.Slug)"
    $sectionName = $section -replace '^\d+-', ''
    $sexProperty = $row.PSObject.Properties['sex']
    $sex = if ($sexProperty) { ([string]$sexProperty.Value).Trim() } else { $null }
    $normalizedName = $displayName.Normalize([Text.NormalizationForm]::FormD)
    $normalizedName = ($normalizedName -replace '\p{Mn}', '').ToLowerInvariant()
    $normalizedName = (($normalizedName -replace '[^a-z0-9\s]', '') -replace '\s+', ' ').Trim()

    if (-not $allStudentIds.Add($studentId)) {
        throw 'Duplicate student IDs were found in the CSV.'
    }
    if (-not $idsByClass[$key].Add($studentId)) {
        throw "Duplicate student IDs were found for Grade $grade $($class.Slug)."
    }
    if (-not $namesByClass[$key].Add($normalizedName)) {
        throw "Duplicate normalized student names were found for Grade $grade $($class.Slug)."
    }

    $recordsByClass[$key].Add([pscustomobject][ordered]@{
        student_id_number = $studentId
        studentId = $studentId
        full_name = $displayName
        displayName = $displayName
        sex = $sex
        grade_level = $grade
        section = $sectionName
        active = $true
    })
}

$generated = [System.Collections.Generic.List[object]]::new()
$migrationRows = [System.Collections.Generic.List[object]]::new()
$migrationKeys = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
$legacyIds = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
$newIds = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
function Get-NormalizedName([string]$Name) {
    $normalized = $Name.Normalize([Text.NormalizationForm]::FormD)
    $normalized = ($normalized -replace '\p{Mn}', '').ToLowerInvariant()
    return (($normalized -replace '[^a-z0-9\s]', '') -replace '\s+', ' ').Trim()
}

function Get-RosterId($Student) {
    $canonicalProperty = $Student.PSObject.Properties['student_id_number']
    $legacyProperty = $Student.PSObject.Properties['studentId']
    if ($null -eq $legacyProperty) { $legacyProperty = $Student.PSObject.Properties['student_id'] }
    $canonical = if ($canonicalProperty) { [string]$canonicalProperty.Value } else { '' }
    $legacy = if ($legacyProperty) { [string]$legacyProperty.Value } else { '' }
    if (-not [string]::IsNullOrWhiteSpace($canonical) -and
        -not [string]::IsNullOrWhiteSpace($legacy) -and
        $canonical.Trim() -ne $legacy.Trim()) {
        throw 'An existing roster has conflicting canonical and legacy student IDs.'
    }
    if ([string]::IsNullOrWhiteSpace($canonical)) { $canonical = $legacy }
    if ([string]::IsNullOrWhiteSpace($canonical)) {
        throw 'An existing roster row is missing its student ID.'
    }
    return $canonical.Trim()
}

foreach ($class in $classes) {
    $key = "$($class.Grade)|$($class.Slug)"
    $records = $recordsByClass[$key]
    if ($records.Count -eq 0) {
        throw "No students found for Grade $($class.Grade) $($class.Slug)."
    }

    $relativePath = Join-Path (Join-Path "grade$($class.Grade)" $class.Slug) 'roster.json'
    $targetPath = Join-Path $outputFullPath $relativePath
    $legacyPath = Join-Path $legacyRootFullPath $relativePath
    $legacyByName = @{}
    if ($PrepareIdMigration) {
        if (-not (Test-Path -LiteralPath $legacyPath -PathType Leaf)) {
            throw "Migration preparation stopped: provide a complete legacy roster at $legacyPath."
        }
        $legacyRoster = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $legacyPath -Raw -Encoding UTF8)
        if ($legacyRoster.Count -ne $records.Count) {
            throw "Migration preparation stopped: legacy Grade $($class.Grade) $($class.Slug) roster count differs from the CSV."
        }
        foreach ($legacyStudent in $legacyRoster) {
            $nameProperty = $legacyStudent.PSObject.Properties['displayName']
            if ($null -eq $nameProperty) {
                throw "Migration preparation stopped: legacy Grade $($class.Grade) $($class.Slug) row has no display name."
            }
            $nameKey = Get-NormalizedName ([string]$nameProperty.Value)
            if ([string]::IsNullOrWhiteSpace($nameKey) -or $legacyByName.ContainsKey($nameKey)) {
                throw "Migration preparation stopped: legacy Grade $($class.Grade) $($class.Slug) names are ambiguous."
            }
            $legacyByName[$nameKey] = Get-RosterId $legacyStudent
        }
    }

    if (Test-Path -LiteralPath $targetPath -PathType Leaf) {
        $currentRoster = ConvertFrom-Json -InputObject (Get-Content -LiteralPath $targetPath -Raw -Encoding UTF8)
        if ($PrepareIdMigration -and $currentRoster.Count -ne $records.Count) {
            throw "Migration preparation stopped: the current Grade $($class.Grade) $($class.Slug) roster count differs from the CSV."
        }

        $currentByName = @{}
        foreach ($currentStudent in $currentRoster) {
            $nameKey = Get-NormalizedName ([string]$currentStudent.displayName)
            if ([string]::IsNullOrWhiteSpace($nameKey) -or $currentByName.ContainsKey($nameKey)) {
                throw "The current Grade $($class.Grade) $($class.Slug) roster has a missing or ambiguous name."
            }
            $currentByName[$nameKey] = $currentStudent
        }
        foreach ($record in $records) {
            $nameKey = Get-NormalizedName ([string]$record.displayName)
            if (-not $currentByName.ContainsKey($nameKey)) {
                if ($PrepareIdMigration) {
                    throw "Migration preparation stopped: a CSV student has no unique match in Grade $($class.Grade) $($class.Slug)."
                }
                continue
            }
            $currentStudent = $currentByName[$nameKey]
            $oldId = Get-RosterId $currentStudent
            if ($PrepareIdMigration) {
                if (-not $legacyByName.ContainsKey($nameKey)) {
                    throw "Migration preparation stopped: a CSV student has no unique legacy match in Grade $($class.Grade) $($class.Slug)."
                }
                $oldId = $legacyByName[$nameKey]
            }
            $newId = [string]$record.student_id_number
            if ($oldId -ne $newId) {
                if (-not $PrepareIdMigration) {
                    throw "The existing Grade $($class.Grade) $($class.Slug) roster uses outdated IDs. Rerun with -PrepareIdMigration to create the protected migration package."
                }
                $pairKey = "$oldId|$($class.Grade)|$($class.Slug)"
                if (-not $migrationKeys.Add($pairKey)) {
                    throw 'The existing rosters contain a duplicate legacy ID within a grade and section.'
                }
                if (-not $legacyIds.Add($pairKey)) {
                    throw 'The existing rosters contain an ambiguous legacy ID mapping.'
                }
                if (-not $newIds.Add($newId)) {
                    throw 'The CSV contains an ambiguous target ID mapping.'
                }
                $migrationRows.Add([pscustomobject]@{
                    LegacyId = $oldId
                    StudentIdNumber = $newId
                    Grade = $class.Grade
                    Section = $class.Slug
                })
            }
            $record.active = $currentStudent.active -ne $false
        }
        if ($PrepareIdMigration -and $currentByName.Count -ne $records.Count) {
            throw "Migration preparation stopped: the current Grade $($class.Grade) $($class.Slug) roster has unmatched students."
        }
    } elseif ($PrepareIdMigration) {
        throw "Migration preparation stopped: current roster is missing at $relativePath."
    }

    $json = ConvertTo-Json -InputObject @($records.ToArray()) -Depth 4
    $generated.Add([pscustomobject]@{
        Grade = $class.Grade
        Slug = $class.Slug
        Count = $records.Count
        RelativePath = $relativePath
        TargetPath = $targetPath
        Json = $json
    })
}

$migrationRelativePath = Join-Path '.migrations' 'student-id-cutover.sql'
$migrationTargetPath = Join-Path $outputFullPath $migrationRelativePath
if ($PrepareIdMigration -and $migrationRows.Count -eq 0) {
    throw 'No changed ID pairs were found. Refusing an empty migration; verify -LegacyRosterRoot points to the old section-roster snapshot.'
}
if ($PrepareIdMigration -and (Test-Path -LiteralPath $migrationTargetPath -PathType Leaf)) {
    throw "The private migration script already exists at $migrationTargetPath. Review and move it before preparing another."
}

$existing = @($generated | Where-Object { Test-Path -LiteralPath $_.TargetPath -PathType Leaf })
if ($existing.Count -gt 0 -and -not $Force) {
    throw "Refusing to overwrite $($existing.Count) existing roster file(s). Review them or rerun with -Force to back them up before replacement."
}

if ($existing.Count -gt 0) {
    $backupRoot = Join-Path $outputFullPath (Join-Path '.backups' ("rosters-" + (Get-Date -Format 'yyyyMMdd-HHmmss')))
    foreach ($entry in $existing) {
        $backupPath = Join-Path $backupRoot $entry.RelativePath
        $backupDirectory = Split-Path -Parent $backupPath
        New-Item -ItemType Directory -Path $backupDirectory -Force | Out-Null
        Copy-Item -LiteralPath $entry.TargetPath -Destination $backupPath
    }
    Write-Output "Backed up existing roster files under $backupRoot"
}

$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
foreach ($entry in $generated) {
    $directory = Split-Path -Parent $entry.TargetPath
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
    [System.IO.File]::WriteAllText($entry.TargetPath, $entry.Json + [Environment]::NewLine, $utf8NoBom)
    Write-Output "Grade $($entry.Grade) $($entry.Slug): $($entry.Count) students -> $($entry.RelativePath)"
}

if ($PrepareIdMigration) {
    $sqlValues = foreach ($mapping in $migrationRows) {
        $legacySql = $mapping.LegacyId.Replace("'", "''")
        $studentSql = $mapping.StudentIdNumber.Replace("'", "''")
        "    ('$legacySql', '$studentSql', '$($mapping.Grade)', '$($mapping.Section)')"
    }
    $migrationSql = @"
-- PRIVATE STUDENT-ID CUTOVER. Contains student-linked identifiers; do not commit or publish.
-- Preconditions: back up the database, apply the current supabase/schema.sql, deploy alias-aware Edge Functions,
-- and confirm this roster CSV is the approved source. Execute this entire script as one transaction.
begin;

create temporary table student_id_migration (
    legacy_student_id text not null,
    student_id_number text not null,
    grade text not null,
    section text not null,
    primary key (legacy_student_id, grade, section),
    unique (student_id_number)
) on commit drop;

insert into student_id_migration (legacy_student_id, student_id_number, grade, section)
values
$($sqlValues -join ",`n");

do `$migration_validation`$
begin
    if exists (
        select 1 from student_id_migration
        where legacy_student_id = student_id_number
    ) then
        raise exception 'Migration contains an unchanged or invalid identifier pair.';
    end if;
    if exists (
        select 1
        from student_id_migration as m
        join public.student_credentials as c on c.student_id = m.legacy_student_id
        where c.grade <> m.grade or c.section <> m.section
    ) then
        raise exception 'A credential maps to a different grade or section; no data was changed.';
    end if;
    if exists (
        select 1
        from student_id_migration as m
        join public.student_credentials as c on c.student_id = m.student_id_number
        where c.student_id <> m.legacy_student_id
    ) then
        raise exception 'A target identifier already belongs to another credential; no data was changed.';
    end if;
    if exists (
        select 1
        from (
            select student_id, grade, section from public.student_auth_sessions
            union all
            select student_id, grade, section from public.student_pin_attempts
            union all
            select student_id, grade, section from public.student_pin_audit
            union all
            select student_id, grade, section from public.student_pin_reset_requests
            union all
            select student_id, grade, section from public.exam_sessions
            union all
            select student_id, grade, section from public.exam_results
        ) as existing
        join student_id_migration as m on m.student_id_number = existing.student_id
    ) then
        raise exception 'A target identifier already appears in student history; no data was changed.';
    end if;
    if exists (
        select 1
        from student_id_migration as m
        join public.student_pin_attempts as old on old.student_id = m.legacy_student_id
            and old.grade = m.grade and old.section = m.section
        join public.student_pin_attempts as current on current.student_id = m.student_id_number
            and current.grade = m.grade and current.section = m.section
    ) then
        raise exception 'PIN-attempt rows would collide; no data was changed.';
    end if;
    if exists (
        select 1
        from student_id_migration as m
        join public.student_pin_reset_requests as old on old.student_id = m.legacy_student_id
            and old.grade = m.grade and old.section = m.section and old.status = 'pending'
        join public.student_pin_reset_requests as current on current.student_id = m.student_id_number
            and current.grade = m.grade and current.section = m.section and current.status = 'pending'
    ) then
        raise exception 'Pending PIN-reset requests would collide; no data was changed.';
    end if;
    if exists (
        select 1
        from student_id_migration as m
        join public.student_id_aliases as a on a.legacy_student_id = m.legacy_student_id
            and a.grade = m.grade and a.section = m.section
        where a.student_id_number <> m.student_id_number
    ) then
        raise exception 'An existing legacy-ID alias has a different target; no data was changed.';
    end if;
    if exists (
        select 1
        from student_id_migration as m
        join public.student_id_aliases as a on a.legacy_student_id = m.student_id_number
            and a.grade = m.grade and a.section = m.section
    ) then
        raise exception 'A target identifier is already a legacy alias; no data was changed.';
    end if;
end;
`$migration_validation`$;

alter table public.student_auth_sessions
    drop constraint if exists student_auth_sessions_student_id_fkey;
alter table public.student_auth_sessions
    drop constraint if exists student_auth_sessions_student_id_number_fkey;

update public.student_credentials as c
set student_id = m.student_id_number
from student_id_migration as m
where c.student_id = m.legacy_student_id
  and c.grade = m.grade
  and c.section = m.section;

update public.student_auth_sessions as d
set student_id = m.student_id_number
from student_id_migration as m
where d.student_id = m.legacy_student_id
  and d.grade = m.grade
  and d.section = m.section;

update public.student_pin_attempts as d
set student_id = m.student_id_number
from student_id_migration as m
where d.student_id = m.legacy_student_id
  and d.grade = m.grade
  and d.section = m.section;

update public.student_pin_audit as d
set student_id = m.student_id_number
from student_id_migration as m
where d.student_id = m.legacy_student_id
  and d.grade = m.grade
  and d.section = m.section;

update public.student_pin_reset_requests as d
set student_id = m.student_id_number
from student_id_migration as m
where d.student_id = m.legacy_student_id
  and d.grade = m.grade
  and d.section = m.section;

update public.exam_sessions as d
set student_id = m.student_id_number
from student_id_migration as m
where d.student_id = m.legacy_student_id
  and d.grade = m.grade
  and d.section = m.section;

update public.exam_results as d
set student_id = m.student_id_number
from student_id_migration as m
where d.student_id = m.legacy_student_id
  and d.grade = m.grade
  and d.section = m.section;

alter table public.student_auth_sessions
    add constraint student_auth_sessions_student_id_fkey
    foreign key (student_id)
    references public.student_credentials(student_id)
    on update cascade on delete cascade;
alter table public.student_auth_sessions
    add constraint student_auth_sessions_student_id_number_fkey
    foreign key (student_id_number)
    references public.student_credentials(student_id_number)
    on update cascade on delete cascade;

insert into public.student_id_aliases (legacy_student_id, student_id_number, grade, section)
select m.legacy_student_id, m.student_id_number, m.grade, m.section
from student_id_migration as m
join public.student_credentials as c on c.student_id = m.student_id_number
    and c.grade = m.grade and c.section = m.section
on conflict (legacy_student_id, grade, section) do nothing;

commit;
"@
    $migrationDirectory = Split-Path -Parent $migrationTargetPath
    New-Item -ItemType Directory -Path $migrationDirectory -Force | Out-Null
    [System.IO.File]::WriteAllText($migrationTargetPath, $migrationSql + [Environment]::NewLine, $utf8NoBom)
    Write-Output "Prepared a guarded database migration for $($migrationRows.Count) changed IDs -> $migrationRelativePath"
}

Write-Output "Generated $($generated.Count) roster files for $($rows.Count) students under $outputFullPath"