using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Windows;
using Microsoft.Win32;

namespace ResidentView.Relay.Admin;

public partial class MainWindow : Window
{
    private readonly HttpClient client = new(){BaseAddress=new Uri("http://127.0.0.1:7444"),Timeout=TimeSpan.FromSeconds(5)};
    private JsonElement[] devices=[];
    public MainWindow(){InitializeComponent();Loaded+=async(_,_)=>await RefreshAll();}
    private static async Task<string> Run(string file,string arguments)
    {
        using var process=Process.Start(new ProcessStartInfo(file,arguments){UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardError=true,CreateNoWindow=true})??throw new InvalidOperationException("无法启动命令");var output=await process.StandardOutput.ReadToEndAsync();var error=await process.StandardError.ReadToEndAsync();await process.WaitForExitAsync();if(process.ExitCode!=0)throw new InvalidOperationException(string.IsNullOrWhiteSpace(error)?$"命令失败 ({process.ExitCode})":error.Trim());return output;
    }
    private async Task RefreshAll()
    {
        try{var status=await client.GetFromJsonAsync<JsonElement>("/v1/admin/status");var configuration=await client.GetFromJsonAsync<JsonElement>("/v1/admin/config");var online=status.GetProperty("agentOnline").GetBoolean();AgentState.Text=online?"在线":"离线";AgentState.Foreground=online?System.Windows.Media.Brushes.SeaGreen:System.Windows.Media.Brushes.IndianRed;SnapshotState.Text=status.TryGetProperty("snapshotRevision",out var revision)&&revision.ValueKind!=JsonValueKind.Null?revision.GetString():"尚无";DeviceCount.Text=status.GetProperty("deviceCount").GetInt32().ToString();StatusDetails.Text=JsonSerializer.Serialize(new{status,configuration},new JsonSerializerOptions{WriteIndented=true});await RefreshDevices();await CheckTailscale();Message.Text=$"最后检查：{DateTime.Now:G}";}catch(Exception error){AgentState.Text="服务不可用";Message.Text=error.Message;}
    }
    private async Task RefreshDevices(){var response=await client.GetFromJsonAsync<JsonElement>("/v1/admin/devices");devices=response.GetProperty("devices").EnumerateArray().ToArray();DeviceGrid.ItemsSource=devices.Select(item=>new{name=item.GetProperty("name").GetString(),deviceId=item.GetProperty("deviceId").GetString(),pairedAt=item.GetProperty("pairedAt").GetDateTimeOffset().LocalDateTime.ToString("g"),lastSeen=item.TryGetProperty("lastSeen",out var seen)&&seen.ValueKind!=JsonValueKind.Null?seen.GetDateTimeOffset().LocalDateTime.ToString("g"):"尚未连接"}).ToList();}
    private async Task CheckTailscale(){try{var raw=await Run("tailscale.exe","status --json");using var document=JsonDocument.Parse(raw);var self=document.RootElement.GetProperty("Self");var online=self.GetProperty("Online").GetBoolean();var dns=self.TryGetProperty("DNSName",out var name)?name.GetString()?.TrimEnd('.'):"";TailscaleState.Text=online?dns??"在线":"离线";}catch{TailscaleState.Text="未安装或离线";}}
    private async void RefreshClick(object sender,RoutedEventArgs e)=>await RefreshAll();
    private async void RefreshDevicesClick(object sender,RoutedEventArgs e)=>await RefreshDevices();
    private async void CheckTailscaleClick(object sender,RoutedEventArgs e){try{var value=await Run("tailscale.exe","serve status --json");StatusDetails.Text=value;Message.Text=value.Contains("7444")?"Serve 已指向移动端口 7444":"Serve 尚未指向 7444，请按部署手册配置";}catch(Exception error){Message.Text=error.Message;}}
    private async void RevokeClick(object sender,RoutedEventArgs e){if(DeviceGrid.SelectedItem is null)return;var id=(string)DeviceGrid.SelectedItem.GetType().GetProperty("deviceId")!.GetValue(DeviceGrid.SelectedItem)!;if(MessageBox.Show("撤销后该手机不能继续访问。内网端仍需执行密钥轮换。","确认撤销",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;await client.DeleteAsync($"/v1/admin/devices/{Uri.EscapeDataString(id)}");await RefreshAll();}
    private async Task Service(string action){try{Message.Text=await Run("sc.exe",$"{action} ResidentViewRelay");await Task.Delay(800);await RefreshAll();}catch(Exception error){Message.Text=error.Message;}}
    private async void StartService(object sender,RoutedEventArgs e)=>await Service("start");
    private async void StopService(object sender,RoutedEventArgs e)=>await Service("stop");
    private async void RestartService(object sender,RoutedEventArgs e){await Service("stop");await Task.Delay(1200);await Service("start");}
    private async void ExportDiagnosticsClick(object sender,RoutedEventArgs e){var dialog=new SaveFileDialog{Filter="JSON 文件|*.json",FileName=$"ResidentView-Relay-Diagnostics-{DateTime.Now:yyyyMMdd-HHmm}.json"};if(dialog.ShowDialog()!=true)return;var tailscale="";try{tailscale=await Run("tailscale.exe","serve status --json");}catch(Exception error){tailscale=error.Message;}var document=new{generatedAt=DateTimeOffset.Now,status=StatusDetails.Text,tailscaleServe=tailscale};await File.WriteAllTextAsync(dialog.FileName,JsonSerializer.Serialize(document,new JsonSerializerOptions{WriteIndented=true}));Message.Text="诊断信息已导出；文件不包含病例正文。";}
}
