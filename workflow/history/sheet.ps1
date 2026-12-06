function Sheet($rows,$dest,$cols=10,$w=145,$h=102) {
 Add-Type -AssemblyName System.Drawing
 $b=[Drawing.Bitmap]::new(($cols*$w),([int][math]::Ceiling($rows.Count/$cols)*$h))
 $g=[Drawing.Graphics]::FromImage($b)
 $g.Clear([Drawing.Color]::WhiteSmoke)
 $g.InterpolationMode='HighQualityBicubic'
 $f=[Drawing.Font]::new('Segoe UI',9)
 for($i=0;$i -lt $rows.Count;$i++){
  $x=($i%$cols)*$w; $y=[math]::Floor($i/$cols)*$h
  $im=[Drawing.Image]::FromFile($rows[$i].path)
  $s=[math]::Min(($w-8)/$im.Width,($h-26)/$im.Height)
  $iw=[int]($im.Width*$s); $ih=[int]($im.Height*$s)
  $g.DrawImage($im,[int]($x+($w-$iw)/2),[int]($y+($h-24-$ih)/2),$iw,$ih)
  $g.DrawString($rows[$i].label,$f,[Drawing.Brushes]::Black,[single]($x+5),[single]($y+$h-23))
  $im.Dispose()
 }
 $b.Save($dest,[Drawing.Imaging.ImageFormat]::Jpeg)
 $f.Dispose(); $g.Dispose(); $b.Dispose()
}
