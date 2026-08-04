local RESOURCE = GetCurrentResourceName()
local INVENTORY_RESOURCE = 'node7-inventory'

local nuiReady = false
local shellOpen = false
local pendingPayload = nil

local function setFocus(enabled)
    if type(SetNuiFocus) == 'function' then
        SetNuiFocus(enabled == true, enabled == true)
    end
    if type(SetNuiFocusKeepInput) == 'function' then
        SetNuiFocusKeepInput(false)
    end
end

local function hideShell(reason)
    shellOpen = false
    pendingPayload = nil
    setFocus(false)
    SendNUIMessage({ action = 'close', reason = reason or 'closed' })
end

RegisterNUICallback('ready', function(_, cb)
    nuiReady = true
    if shellOpen and pendingPayload then
        SendNUIMessage({ action = 'openPayload', payload = pendingPayload })
        pendingPayload = nil
    else
        SendNUIMessage({ action = 'close', reason = 'startup_hidden' })
    end
    cb({ ok = true })
end)

RegisterNUICallback('opened', function(_, cb)
    if shellOpen then
        setFocus(true)
    else
        setFocus(false)
        SendNUIMessage({ action = 'close', reason = 'stale_open' })
    end
    cb({ ok = true })
end)

RegisterNUICallback('close', function(_, cb)
    hideShell('nui')
    cb({ ok = true })
end)

RegisterNUICallback('inventoryAction', function(data, cb)
    local action = type(data) == 'table' and tostring(data.action or '') or ''
    local payload = type(data) == 'table' and type(data.payload) == 'table' and data.payload or {}

    if action == '' or GetResourceState(INVENTORY_RESOURCE) ~= 'started' then
        cb(false)
        return
    end

    local ok, result = pcall(function()
        return exports[INVENTORY_RESOURCE]:HandleShellAction(action, payload)
    end)

    cb(ok and result ~= nil and result or false)
end)

exports('OpenShell', function(payload)
    if type(payload) ~= 'table' then return false end

    shellOpen = true
    setFocus(false)

    if nuiReady then
        SendNUIMessage({ action = 'openPayload', payload = payload })
    else
        pendingPayload = payload
    end

    return true
end)

exports('UpdateShell', function(payload)
    if type(payload) ~= 'table' then return false end
    if nuiReady then
        SendNUIMessage({ action = 'updatePayload', payload = payload })
    elseif shellOpen then
        pendingPayload = payload
    end
    return true
end)

exports('CloseShell', function(reason)
    hideShell(reason or 'inventory')
    return true
end)

exports('IsOpen', function()
    return shellOpen
end)

AddEventHandler('onClientResourceStart', function(resourceName)
    if resourceName ~= RESOURCE then return end
    nuiReady = false
    hideShell('resource_start')
end)

AddEventHandler('onResourceStop', function(resourceName)
    if resourceName ~= RESOURCE then return end
    setFocus(false)
end)
